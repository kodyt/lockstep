#!/bin/bash
set -euo pipefail

# Xcode Cloud clones just the tracked files, so it must restore the npm
# workspaces and the CocoaPods dependencies before opening the iOS workspace.
: "${CI_PRIMARY_REPOSITORY_PATH:?Run this script from Xcode Cloud}"
cd "$CI_PRIMARY_REPOSITORY_PATH"

# Use a supported modern Node version; install Node 24 LTS if needed.
if ! command -v node >/dev/null 2>&1 || ! node -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major > 24 || (major === 24 && minor >= 3) ? 0 : 1)'; then
  brew install node@24
  export PATH="$(brew --prefix node@24)/bin:$PATH"
fi
node --version
npm --version
npm ci --include=dev

# The ignored local .env is not in the clone. Supply only the public client
# values from the Xcode Cloud workflow, never the Supabase service-role key.
: "${EXPO_PUBLIC_SUPABASE_URL:?Set EXPO_PUBLIC_SUPABASE_URL in the Xcode Cloud workflow}"
: "${EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY:?Set EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY in the Xcode Cloud workflow}"
export EXPO_PUBLIC_API_BASE="https://bqsveejurodibwwutfaj.supabase.co/functions/v1/api/v1"
npm --workspace apps/mobile run check:release
printf 'EXPO_PUBLIC_SUPABASE_URL=%s\nEXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=%s\nEXPO_PUBLIC_API_BASE=%s\n' \
  "$EXPO_PUBLIC_SUPABASE_URL" "$EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY" "$EXPO_PUBLIC_API_BASE" > apps/mobile/.env

if ! command -v pod >/dev/null 2>&1; then
  brew install cocoapods
fi
cd apps/mobile/ios
# Use the committed Podfile.lock to resolve dependencies, but allow CocoaPods
# to refresh platform/tool-version metadata in the disposable cloud checkout.
# Build 2 failed in --deployment mode on an ExpoModulesCore spec checksum and
# the CocoaPods version (local 1.16.2; cloud 1.17.0). Do not use pod update.
pod --version
pod install

# Preserve Node's absolute path for the later Xcode bundling phase.
node_binary="$(command -v node)"
printf 'export NODE_BINARY="%s"\nexport PATH="%s:$PATH"\n' "$node_binary" "$(dirname "$node_binary")" > .xcode.env.local
