# Lockstep contributor and agent instructions

Read README.md, docs/DEVELOPMENT.md, docs/RELEASE.md, docs/TESTING.md and the relevant feature issue. Inspect git status and actual code; preserve unrelated work.

## Definition of done (every feature and bug fix)
- Add focused automated unit tests for every new or changed behavior, including a regression reproducing each fixed bug. Prefer tests for publicly observable behavior, not implementation trivia. Write the failing test first when practical; confirm it passes after the fix.
- Cover happy paths, boundaries, invalid inputs, empty/missing data, failure/retry/cancellation, permissions and account switches where applicable. Do not mock the function under test; fake only external boundaries. Use deterministic synthetic fixtures, no production accounts, real Health data or secrets.
- For API changes, test validation, authenticated identity, authorization (including nonmembers), response contracts, errors, duplicate/retry behavior, and existing client compatibility. For migrations, add rollback-only SQL integration tests for constraints, RLS, RPCs, cascades and abuse cases. Never run experimental SQL against production.
- For UI/native changes, test pure logic and meaningful interactions, loading/empty/error states, accessibility, permission denial, offline behavior, cold launch and navigation. Use a simulator/physical device for native launch, HealthKit, deep links, and signed builds; JS unit tests cannot certify these.
- Run `npm test` and `npm run test:coverage` from the repo root. If SQL changes, run `npm run test:db` against the isolated local Supabase stack. For mobile changes, run release preflight and a production iOS bundle export, and validate real-device functionality before release. See docs/TESTING.md.
- Fix failures and add tests before declaring completion; never skip, weaken, or delete checks or lower coverage thresholds just to get green CI. Disclose failures, warnings, untested paths and environment blockers accurately. A passing suite is not a guarantee of no crashes.
- Keep the submitted app and production compatible. Use feature branches and PRs; do not push to main or deploy production without explicit approval. CI must be green before merge. Never expose secrets or sensitive user information in logs, fixtures, issues, or artifacts.

## Test locations
- Mobile: apps/mobile/test/*.test.mjs (Node test runner)
- API: apps/api/test/*.test.js (Node test runner)
- Edge: supabase/functions/api/gateway_test.js (Deno; regenerate ignored sources from apps/api/src)
- SQL: apps/api/supabase/tests/*_smoke.sql (local Supabase, rollback-only)
- Release/native metadata: scripts/test-native-config.py

If a new subsystem needs a new test harness, add it to the root test command and CI rather than relying only on manual testing.
