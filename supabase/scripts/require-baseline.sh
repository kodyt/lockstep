#!/usr/bin/env bash
set -euo pipefail

# Consume the CLI's local/remote migration history table. Require the exact
# baseline version in BOTH columns. Fail closed if the format changes or the
# baseline hasn't been reconciled; don't rely only on the GitHub enable switch.
# CLI 3.8.0 may render Markdown-style backticks around the version columns.
if ! sed 's/│/|/g; s/`//g' | awk -F'|' '
  $1 ~ /^[[:space:]]*20261230000000[[:space:]]*$/ &&
  $2 ~ /^[[:space:]]*20261230000000[[:space:]]*$/ { found = 1 }
  END { exit !found }
'; then
  echo "Production baseline 20261230000000 is not recorded as applied. Follow supabase/README.md before deploying." >&2
  exit 1
fi
