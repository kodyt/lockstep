# Lockstep developer and AI contributor guide

This guide is the starting point for developers and AI coding agents taking over the project. Read the [README and roadmap](../README.md), inspect the actual code and current Git status, and read the applicable release or database documentation before changing a feature. Treat the code and checked-in configuration as the source of truth; the roadmap is not an implementation specification.

## Product boundaries

Lockstep is an iOS-first, private social step competition app. Version 1.0 prioritizes reliable Apple Health sync, personal progress, group challenges and release readiness. Screen Time blocking, background HealthKit sync, notifications, widgets, Garmin, custom challenge durations and reactions are 1.1 proposals, tracked in [the backlog](VERSION_1_1_BACKLOG.md). Do not expose prototype capabilities as working features.

Current native app display name: Lockstep. App Store listing: Lockstep: Step Challenges. Bundle ID: `com.kt2102.lockstep`. SKU: `LOCKSTEP-IOS`. The Xcode scheme, auth URL scheme and database identifiers must not be renamed as part of a visual rebrand.

## Architecture and code map

```text
iOS / React Native
  |-- Supabase Auth (publishable key, session, PKCE)
  |-- Swift HealthKit (read-only daily step aggregates)
  '-- HTTPS /v1 API (Bearer user token)
          |-- Express routes (local Node or Supabase Edge gateway)
          '-- Supabase PostgreSQL (server credential, RLS, RPCs)
```

| Path | Responsibility |
| --- | --- |
| `apps/mobile/App.js` | Auth/deep-link lifecycle, onboarding, navigation and app providers |
| `apps/mobile/src/screens/` | Home, Progress, groups/leaderboards, Profile, authentication |
| `apps/mobile/src/components/`, `src/theme/index.js` | Reusable UI and design tokens |
| `apps/mobile/src/context/HealthSyncContext.js` | Per-account/device HealthKit consent, foreground sync and refresh |
| `apps/mobile/src/services/healthkit.js`, `healthSyncSchedule.js` | Native bridge and scheduling |
| `apps/mobile/src/services/api.js`, `supabase.js` | Authenticated API client and Supabase session |
| `apps/mobile/src/services/progressStats.js` | Date and progress calculations |
| `apps/mobile/ios/Lockstep/` | Tracked Swift/Objective-C bridge, AppDelegate, plist, entitlements, privacy manifest |
| `apps/api/src/app.js`, `auth.js` | Canonical Express routes and verified user identity |
| `apps/api/src/nameModeration.js` | Pure name validator shared with mobile forms and packaged for the Edge runtime |
| `apps/api/src/stepDates.js`, `leaderboard.js`, `privacy.js` | Date logic, ranking and public policy/support content |
| `supabase/functions/api/` | Edge gateway, credentials adapter and Deno configuration |
| `apps/api/scripts/prepare-edge.js` | Generates Edge sources from the canonical API |
| `supabase/migrations/` | Only deployable database migration history |
| `apps/api/supabase/` | Historical SQL and rollback-only smoke tests |
| `.github/workflows/supabase-migrations.yml` | Guarded production migration check/deploy on main |
| `apps/mobile/ios/ci_scripts/` | Xcode Cloud post-clone dependency setup |

The API supports public `GET /v1/health`, `/v1/privacy` and `/v1/support`; protected routes include `/v1/me`, `/v1/profile`, `/v1/dashboard`, `/v1/steps/today`, `POST /v1/steps/sync`, group creation/join/leave/invite management and `/v1/leaderboard`. Read the route definitions and tests for actual request and response contracts. Some unused prototype app-management routes remain; they do not implement Screen Time blocking.

## Set up a development environment

Use a separate Supabase development project or local stack for synthetic data. Do not seed/reset the existing production database. Current source uses npm workspaces, Expo SDK 57, React Native 0.86 and a tracked iOS native project; install the compatible Node, Deno, Xcode and CocoaPods toolchain. Consult the lockfile, [release guide](RELEASE.md) and Xcode Cloud post-clone script for build requirements.

From the repo root:

```sh
npm install
# Create development-only env files if they do not already exist.
test -f apps/api/.env || cp apps/api/.env.example apps/api/.env
test -f apps/mobile/.env || cp apps/mobile/.env.example apps/mobile/.env
```

Populate the example variables from your development project:

| Location | Variables |
| --- | --- |
| API only | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_PUBLISHABLE_KEY`, `PORT` (default 4000), `LOCKSTEP_SUPPORT_EMAIL` |
| Mobile | `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `EXPO_PUBLIC_API_BASE` |

Use `http://localhost:4000/v1` for simulator development, or the Mac's reachable LAN IP for a physical iPhone. Release builds use the hosted HTTPS endpoint, not a local server. Never embed a service-role/secret key, database password, SMTP credential, review account password or access token in the mobile app, source control or logs. Do not overwrite existing env files.

For a new empty development database, apply the root migrations using a separately linked development target/local stack, then run the SQL smoke tests. **Do not replay the historical SQL or baseline against the existing production database.** See [Supabase README](../supabase/README.md).

```sh
npm --workspace apps/api run check:db
npm run dev:api
# In a second terminal (native iOS development build required):
npm run ios:mobile
# For subsequent JS development with the installed dev client:
npm run dev:mobile
```

Use a physical iPhone to validate actual HealthKit reads, native permissions, deep links, and background/foreground behavior. Expo Go is not a substitute for the custom native build.

## Invariants for new features

### Auth and privacy

- Every protected server operation verifies the Supabase user access token. Derive identity from that verified user, never trust a request-provided user ID; retain account-switch guards in the app.
- Keep RLS and server-only access to application tables. Moderation reports and block relationships are service-only data. Never expose a public moderation queue. The database filters mutual blocks before computing rankings and checks new joins; see the [moderation runbook](MODERATION.md). Group membership and owner authorization must be checked on the server/RPC, including visibility of aggregate steps and invite codes.
- Email verification and legacy recovery links use PKCE and the exact callbacks `lockstep://auth/confirm` and `lockstep://auth/recovery`. Open links on the initiating device to retain the verifier. Code-capable builds also verify six-digit reset codes with Supabase `verifyOtp({ type: "recovery", email, token })` and show the reset form only after the authenticated recovery event. Roll out the code-only recovery template after updating testers. Hosted SMTP and templates are configured independently; see [instructions](../supabase/templates/README.md).
- Account deletion must remain a hard Auth deletion with transactional group ownership transfer and removal of personal data. Do not re-create deleted accounts with stale sessions.
- Do not expose member emails, raw samples, tokens, invitation secrets or sensitive health records in UI, telemetry or logs. Review privacy manifest, disclosures and permissions when adding a data type.

### Step and competition data

- HealthKit is read-only and opt-in, with account/device-specific sync consent. Upload only daily aggregate totals; never send raw HealthKit samples. Stopping sync stops future uploads, not previously shared totals; account deletion removes them.
- The current sync reads up to seven recent days, with idempotent per-user/per-date upserts and corrections. Missing measurements are unknown, not zero. A measured zero is valid.
- Automatic sync runs only while active (launch/resume, leaderboard focus and roughly ten-minute intervals), with one-minute automatic attempt throttling and coalesced uploads. The open leaderboard refreshes server totals every minute. Do not promise periodic background delivery.
- Use local calendar date keys, not UTC timestamps sliced into dates. Weekly standings are Monday–Sunday, counting elapsed dates; keep ties consistent and group data private to current members.
- `/v1/profile` retains the last-seven-day `history` and adds `history30` for saved account history. It is not a 30-day HealthKit backfill; old servers may omit `history30`. Keep additive responses compatible with already-installed TestFlight builds.
- Casual competition is not anti-cheat certified. Do not represent uploaded totals as independently verified evidence or enable material prizes without a separate integrity design.

### UI and native builds

- Reuse the shared theme and existing components. Include loading, empty, permission-denied, stale/offline and error/retry states. Do not substitute fictional counts for failed requests. Prefer readable, accessible touch targets.
- Home is an overview; Progress owns historical charts; Leaderboard owns group competition; Profile owns account, permission and privacy actions.
- The manually maintained native iOS project includes a custom HealthKit bridge and UIKit scene lifecycle configuration. Do not run `expo prebuild --clean` or replace these native files wholesale. Keep both Apple Health purpose strings and the privacy manifest consistent with the actual permissions.
- Keep the signing identity, app identifiers, production endpoints and Xcode Cloud build configuration intact unless explicitly changing them.

## Validate before merging

Follow [AGENTS.md](../AGENTS.md) and the [testing and CI guide](TESTING.md). Every feature and bug fix requires new automated regression coverage.

```sh
npm --workspace apps/mobile test
npm --workspace apps/api test
npm --workspace apps/api run test:edge
# With the appropriate public release configuration:
EXPO_PUBLIC_API_BASE=https://bqsveejurodibwwutfaj.supabase.co/functions/v1/api/v1 npm --workspace apps/mobile run check:release
git diff --check
```

The Edge tests regenerate ignored sources under `supabase/functions/api/generated/`; edit `apps/api/src/` instead. Add focused regression tests for any changed API contract or pure calculation. Run the rollback-only moderation, group and deletion SQL smoke tests in an appropriate test database when modifying relevant SQL. For UI changes test small screens, navigation, pull-to-refresh, denied/no-data states, failed network requests, account switches, and actual data. A JS bundle/export or release preflight is not proof that a signed iOS build works.

## Production delivery

Use a branch and review the intended diff before merging into `main`. A main push triggers the configured Xcode Cloud workflow and GitHub migration workflow. Avoid changing production infrastructure without an explicit release decision.

- **Database:** create a new timestamped SQL file using `npx supabase@3.8.0 migration new <feature_name>`. Test against a separate database. The existing baseline `20261230000000_lockstep_baseline.sql` represents previously applied production SQL and was reported reconciled. Never edit/reapply it or automate migration repairs, resets, seeds or history bypasses. The main workflow uses `SUPABASE_MIGRATIONS_READY=true`, `SUPABASE_ACCESS_TOKEN`, and `SUPABASE_DB_PASSWORD` (Actions settings, not source). Follow [migration safeguards](../supabase/README.md).
- **API:** the canonical Express source runs locally and is bundled for the single production `api` Edge Function. The migration workflow does **not** deploy it. When explicitly approved and linked to the intended project, run `npm run deploy:edge` from the repo root. Verify public health and unauthenticated 401 responses, then test authenticated behavior with disposable accounts.
- **iOS:** Xcode Cloud builds from main and delivers through App Store Connect/TestFlight according to its workflow. Verify processing, entitlement/purpose strings, correct bundle ID and real-device launch. Read [release checklist](RELEASE.md) and [listing draft](APP_STORE_LISTING.md). An internal TestFlight build is not a public App Store release.
- **Auth email:** custom SMTP and branded templates are dashboard changes, separate from migrations and function deploys. Test actual confirmation and recovery delivery before expanding testers.

## AI agent and contributor checklist

1. Inspect Git status, current implementation, relevant tests and linked issue; preserve unrelated changes.
2. Confirm release scope, existing behavior and any potentially sensitive data, native permissions, or migrations. Ask before changing production resources, signing, or destructive operations.
3. Keep changes small, use established interfaces and shared patterns, and preserve backward compatibility with deployed clients.
4. Test success, failure, unauthorized requests, missing data and account switches as appropriate. Do not fabricate test results or claim a planned feature is live.
5. Update this guide, README or release instructions if workflow or capability changes; document migration/API deployment ordering and remaining real-device checks.
6. Summarize modified files, validation, limitations, and next steps. Do not commit credentials, generated Edge assets, native build outputs, user data, or unrelated workspace changes. Push/deploy only within authorized scope.
