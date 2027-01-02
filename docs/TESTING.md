# Lockstep testing and release gates

Every behavior change needs a test. See [AGENTS.md](../AGENTS.md) for the definition of done.

## Fast local checks

Use Node 24 LTS (24.3+), npm dependencies from the lockfile, Deno 2, and Python 3.

```sh
npm ci --include=dev
npm test
npm run test:coverage
```

The root test command runs mobile and API Node tests, the actual Deno Edge gateway type/runtime tests and cross-platform native metadata tests. Coverage reports cover the exercised JS service/route modules, not the entire app UI or native code. Do not lower thresholds to pass a change. Add tests for newly introduced paths. Tests use fake transport/auth/native dependencies rather than real credentials.

## Database integration

With Docker running and Supabase CLI 3.8.0 installed, start an isolated local stack from the repository root. Never link or target production for tests.

```sh
npx supabase@3.8.0 start -x edge-runtime
npx supabase@3.8.0 db push --local --skip-vault
npm run test:db
```

Install PostgreSQL client `psql` first. The script hardcodes the local default address 127.0.0.1:54322 and runs all rollback-only *_smoke.sql files with ON_ERROR_STOP. Do not use it with a port forwarded to a hosted database. CI uses a fresh ephemeral stack; local tests must use disposable data. Do not reset a database with real data.

## CI and pull requests

The **Quality checks** workflow runs directly on pull requests to main or manually. The **Deploy Supabase migrations** workflow invokes the same reusable quality workflow on main pushes and requires both jobs to succeed before any production migration. It installs locked dependencies, runs coverage, Edge and native configuration tests, performs a release preflight, exports a production iOS JS bundle, and starts a separate isolated local Supabase stack for SQL tests. No production credentials are required for the quality jobs.

Keep main deployable: create feature branches, open pull requests, require the Unit tests and iOS bundle and Isolated database integration tests checks in GitHub branch protection/rulesets when available, and merge after review. Production migrations are gated by quality results; Xcode Cloud is still separate and can start a build before GitHub Actions finishes. Do not push unfinished work to main.

## Signed/device acceptance

A successful Metro export and plist checks do not execute Swift, launch UIKit, or prove Apple Health behavior. The checked-in native config tests protect prior missing-purpose-string and scene-lifecycle regressions. Before releasing, install the exact signed candidate through TestFlight on a physical iPhone. Test cold launch, foreground/resume, small-screen keyboard, offline/reconnect, sign-up and confirmation, both valid/expired/wrong recovery codes, Apple Health authorization/denial/sync, multi-account group joins and rankings, moderation report/block/unblock, and deletion using disposable accounts. Test actual hosted Auth configuration: Email OTP length must match the client (six for 1.0.0), and a newly requested email must have the expected code length. The local config contract test cannot validate live settings or email delivery.

For native launch crashes, inspect Xcode Organizer or TestFlight crash reports and record the exact build and OS. Next increment: add native XCTest/component and simulator E2E launch/navigation tests with isolated test configuration, then run on a suitable macOS/Xcode runner. Background HealthKit and Screen Time behavior need physical-device testing and permissions.
