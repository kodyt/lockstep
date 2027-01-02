# Lockstep — Phase 5 TestFlight release plan

The app display name is **Lockstep**. The user reports updating the existing App Store Connect record to **Lockstep: Step Challenges** (verify the saved title before uploading). The workspace, Xcode scheme, bundle ID, Supabase project, authentication callback URLs, and database identifiers are unchanged. App Store Connect SKU: `LOCKSTEP-IOS`.

## Architecture and cost

Use the existing Supabase Free project for Auth, PostgreSQL, and one Edge Function named `api`. No EC2, NAT gateway, RDS, load balancer, or second database. The mobile app talks directly to Supabase Auth with a publishable key, then sends user access tokens over HTTPS to the API. The API verifies every protected request against Auth before calling PostgreSQL with a server-only credential. SQL RPCs perform membership checks and aggregation in the database; daily totals are upserted per user/date rather than uploading individual samples. Local development continues to use the same Express routes on port 4000.

References: [Supabase pricing](https://supabase.com/pricing), [Edge Function quotas](https://supabase.com/docs/guides/functions/pricing), [Express routing](https://supabase.com/docs/guides/functions/routing), [Free project pausing](https://supabase.com/kb/faqs/platform/free-project-pausing). Free includes 500 MB database, 50k monthly active users, 5 GB egress and 500k function invocations/month (check current dashboard quotas). Free projects can pause after low activity over a week, have limited backups and no production SLA. Do not use artificial keep-alive pings. A small beta of 50 users opening the app twice daily at 10 API requests/session uses about 30,000 invocations in a 30-day month, before extra refreshes. Monitor database size, egress, Auth email rates and invocation counts; upgrade only when reliability or usage justifies it.

Design decisions:
- Stateless API, no persistent server filesystem or scheduler, no Redis. A single function keeps access checks consistent and reduces cold starts.
- Health sync on launch/resume, leaderboard focus, every 10 minutes while active, and explicit sync (automatic requests are throttled and concurrent uploads share one operation). Open group leaderboards refresh server totals every minute; no background polling or upload. Weekly totals use Monday–Sunday calendar labels, counting elapsed days only.
- Step data is sensitive; never log token, request body, step totals, group invitation secrets, or emails. RLS blocks direct client access to app tables; service credentials remain server-side. Use a distinct test project for synthetic data.
- Health endpoints must return quickly; mobile has a 15-second timeout. Retry read requests manually; mutations should not be blindly retried. Upsert and join are idempotent.
- Current member invitations are bearer-style UUID codes; keep private, allow owner rotation. No universal links/invite claims for MVP.
- Auth validates the token with Supabase; verified user ID is the only source of identity. SQL enforces authorization and transaction boundaries. New account deletion is a hard Auth deletion plus transactional group transfer and cascading personal data removal; FK prevents stale-token profile recreation. Data is not proof against tampered clients; MVP is casual competition, not prize-bearing.
- For larger deployments: add persistent per-user/IP rate limiting at the gateway/database (rather than per ephemeral worker), monitoring of errors/latency and quotas, restore drills and retention review. Do not enable public signups at scale before doing this.
- Render Free is the simple Node fallback but [sleeps after 15 minutes](https://render.com/docs/free), with ~one minute wake-up, incompatible with current 15-second request timeout. AWS Lambda/API Gateway is viable later but adds IAM, observability, billing and deployment resources; no need now.

## 1. Prepare database (existing project)

Production's original schema and the three December 30, 2026 migrations were applied through the SQL Editor. The versioned baseline and GitHub Actions migration workflow are now in the root `supabase/` directory. Complete the one-time [migration baseline and CI setup](../supabase/README.md) before enabling automatic deployment. Do not reapply the baseline or historical SQL against the existing production project. Future migrations belong only in `supabase/migrations/`, not under `apps/api/supabase/migrations/`.

The production migration job requires the reusable [quality checks](TESTING.md) to pass first. Open a pull request, verify both quality jobs, then merge when ready; Xcode Cloud remains independently triggered by its configured workflow.

Run `apps/api/supabase/tests/groups_smoke.sql` and `apps/api/supabase/tests/account_deletion_smoke.sql` in the SQL Editor. Both roll back all test records. Run `npm --workspace apps/api test`. Restart the local API. If account-deletion migration fails, do not ship account deletion until corrected. Existing orphan UUID identities from older development data are not automatically deleted; review separately.

## 2. Deploy API (no paid resources)

The CLI has been initialized and linked from the **repository root** to the existing Lockstep project (`bqsveejurodibwwutfaj`). Do not initialize or link a second project from `apps/api`. The root `supabase/migrations/` directory is the deployable migration history; historical SQL and smoke tests remain in `apps/api/supabase`. The GitHub Actions workflow deploys pending migrations on main pushes only after the verified baseline and repository enable variable are configured. This is independent of Edge Function deployment.

Deno is installed at `~/.deno/bin/deno`. VS Code workspace settings scope Deno to `supabase/functions` and use its explicit executable path. On another machine, install Deno from [the official installation guide](https://docs.deno.com/runtime/getting_started/installation/) and adjust the editor path if necessary.

From the repository root (with npm dependencies already installed):

```sh
npm --workspace apps/api test
npm --workspace apps/api run test:edge
```

The second command regenerates the allowlisted API source and dependency import map from the npm lockfile, checks the entry point in Deno, and tests the actual gateway with fake clients. No credentials or live database are needed. The generated source is ignored by git; always regenerate it after changing API source. The single deployment command runs both test suites and prompts for approval before publishing:

```sh
npm run deploy:edge
# Or, after passing the two tests above:
npx supabase functions deploy api --use-api
```

Choose Yes only when ready to deploy the real API on the linked production project (not the original starter template). The `--use-api` flag bundles remotely without Docker. The hosted API base is:

```
https://bqsveejurodibwwutfaj.supabase.co/functions/v1/api/v1
```

The root function's `verify_jwt` flag is disabled **only because** the shared Express middleware independently validates every protected route against Supabase Auth. Health/privacy/support are explicitly public. The function uses Supabase-managed named server and publishable keys, with single-key and legacy JWT fallbacks. Never put the server key in Expo or deploy local .env files. Check function logs for errors without dumping payloads.

The policy defaults to the approved public email `lockstephelp@gmail.com`; no extra secret is necessary. If needed, set `LOCKSTEP_SUPPORT_EMAIL` to override it. Supabase shared domains do not support serving HTML directly ([documented limitation](https://supabase.com/docs/guides/functions/limits)); the hosted policy deliberately uses readable plain text, while local development renders HTML. Confirm the hosted policy is readable and matches actual practices before using the URL in App Store Connect.

After deployment, run the non-mutating public/unauthenticated smoke checks:

```sh
BASE=https://bqsveejurodibwwutfaj.supabase.co/functions/v1/api/v1
curl --fail "$BASE/health" # JSON with ok: true
curl --fail "$BASE/privacy" # policy text with support address
curl --fail "$BASE/support" # support contact and help (after redeploy)
curl -i "$BASE/me" # must be 401, never return user data
curl -i -H 'Authorization: Bearer invalid' "$BASE/me" # must be 401
```

The user confirmed successful production deployment of `api`, public health HTTP 200, and unauthenticated profile HTTP 401. Before archiving, check the public privacy policy URL and invalid-token response as well. Full authenticated smoke testing will take place on the initial internal TestFlight build (one tester), using disposable app accounts where possible. Never delete a real account for a smoke test.

For rollback, redeploy the last known-good source revision using the same preparation and deployment commands. Do not roll back or reset the database automatically. If this is the first deployment and the API must be taken offline, confirm that no users rely on it before deleting the function via the Supabase dashboard.

## 3. Auth email, privacy and iOS signing

See [App Store listing draft](APP_STORE_LISTING.md) for the full metadata, public privacy/support URLs, screenshot plan, and disclosure checklist. The support endpoint must be redeployed before use.

- Initial internal-only TestFlight: use [Supabase default SMTP](https://supabase.com/docs/guides/auth/auth-smtp) with an email address belonging to the Supabase project organization. The default service is best effort and currently limited to two emails/hour across the project. No custom sender/domain is required for this one-person test. Keep the Email provider, new signup, and email confirmation enabled and use the standard confirmation/recovery link templates. The user confirmed that both `lockstep://auth/confirm` and `lockstep://auth/recovery` are already allowed redirect URLs. Test confirmation and recovery on the same physical iPhone that initiated each PKCE request. Before inviting anyone outside the Supabase organization, configure custom SMTP with a verified sender and test delivery. Do not invite additional testers into the Supabase organization just to bypass SMTP restrictions.
- Review the public privacy policy at the deployed `/v1/privacy` URL; verify support email, add that URL in App Store Connect and the support URL/contact as required. Declare email, user identifier, display name, fitness data and relevant other data according to actual collection; no tracking/advertising. Review logs and backup retention. See [Apple health and fitness privacy guidance](https://developer.apple.com/health-fitness/) and [account deletion](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion).
- Native target now contains only the read-only HealthKit bridge; old Screen Time sources remain in git but are not compiled/embedded. No FamilyControls, App Groups or HealthKit background-delivery entitlements in MVP. Verify HealthKit capability for bundle `com.kt2102.lockstep` in Apple Developer, regenerate provisioning profile if needed. An existing development client needs rebuilding to test the new native module.
- Apple's developer account, agreements and signing/credentials remain user-controlled. Do not request distribution Family Controls entitlement for this version.

### Internal TestFlight preflight (December 30, 2026)

Verified locally:
- Xcode 26.2 with iOS 26.2 SDK and deployment target iOS 16.4 meet Apple's [current upload requirements](https://developer.apple.com/support/upcoming-requirements/).
- Native app icon is 1024×1024, without alpha; the Expo source icon has alpha, so re-check if regenerating native assets.
- Native Info.plist, privacy manifest and HealthKit entitlement parse successfully; the main target contains only the MVP HealthKit sources and no extension dependency. Release archive scheme uses Release configuration. Confirm actual signed archive entitlements/resources after building.
- Mobile production environment preflight passes with the hosted API base. Local development .env remains separate.

Still to verify: active Apple Developer membership, registered App ID `com.kt2102.lockstep` with HealthKit capability, distribution provisioning/signing, readable public privacy policy, export compliance determination, and actual archive validation. The current project version is 0.1.0, build 1; keep it for the initial internal beta unless already uploaded. Use English (U.S.), iOS, SKU `LOCKSTEP-IOS` and the Health & Fitness category (if available). The user confirmed the app record was created with SKU `LOCKSTEP-IOS` and the existing bundle ID, and reported changing its App Store title to Lockstep: Step Challenges. Redeploy the API after the privacy policy branding change before attaching that URL to App Store Connect. For the first internal build, screenshots, promotional copy, and public App Review can wait.

Draft privacy declarations for eventual App Store submission: name/display name, email address, user ID, Health and Fitness (step totals from HealthKit), and other user content (group names/invitations), linked to identity for app functionality, not advertising/tracking. Before final submission, confirm service/SDK diagnostics, retention, and actual behaviors; use Xcode archive privacy report, Apple’s [privacy definitions](https://developer.apple.com/app-store/app-privacy-details/), and review HealthKit and user-generated-content requirements. The existing `ITSAppUsesNonExemptEncryption=false` setting is not a substitute for confirming how the released binary uses encryption and completing Apple's export compliance questions if required.

## 4. Build and TestFlight

### Xcode Cloud (GitHub main branch)

The tracked `apps/mobile/ios/ci_scripts/ci_post_clone.sh` installs the root npm workspaces and CocoaPods in the clean cloud checkout and validates the production environment. It creates only ignored local build-environment files and pins the production API endpoint. Set these workflow environment variables in Xcode Cloud **before** pushing a change to the main branch:

- `EXPO_PUBLIC_SUPABASE_URL` = `https://bqsveejurodibwwutfaj.supabase.co`
- `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` = the public publishable key for that project (copy from the existing local mobile .env or Supabase dashboard; never a service-role/secret key).

Choose the Lockstep workspace and scheme, a Release archive action, and an internal TestFlight distribution post-action if desired. Keep the internal test group self-only. The first cloud run (Build 2, commit `93a55fa`) reached CocoaPods installation but failed in `pod install --deployment` because the cloud uses CocoaPods 1.17.0 instead of the lockfile's 1.16.2 and recalculated the ExpoModulesCore podspec checksum. The script now runs `pod install` using the existing lockfile (not `pod update`), allowing metadata refresh in the disposable cloud checkout. Verify the next run. Build 2 also had a Build - iOS action only; configure Archive - iOS with internal TestFlight distribution before expecting an installable beta.

From the repo root, fetch and check the remote branch status, stage the reviewed source changes (including the executable CI script), and push normally; do not force-push. Review the staged files for credentials and generated assets before committing. A push to main will trigger the configured branch-change workflow; it does not redeploy the Supabase Edge Function.

Build 3 compiled successfully, and Build 4 reached App Store Connect for Lockstep: Step Challenges (Apple app ID 6854347728) but was rejected with ITMS-90683 for a missing `NSHealthUpdateUsageDescription`. Both the native Info.plist and Expo config now contain the required purpose strings, accurately stating that the app only reads step totals and does not write to Apple Health. The unused background-delivery entitlement was removed; the HealthKit coordinator continues to request `toShare: []`. The mobile release preflight checks these native property lists on macOS, including Xcode Cloud. Push the fix and verify that the next cloud archive has a new build number and finishes App Store Connect processing before installing through TestFlight. No backend redeployment is needed for this fix.

Build 5 passed App Store Connect validation and installed from TestFlight, but immediately crashed on iOS 27.2.1. Xcode Organizer confirmed `EXC_BREAKPOINT (SIGTRAP)` in UIKit's `UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption` during launch. Xcode 27 / iOS 27 requires UIKit scene lifecycle adoption. Expo 57.0.31 supports the [SDK 57 scene opt-in](https://github.com/expo/fyi/blob/main/ios-scene-lifecycle.md#staying-on-sdk-57-with-xcode-27): the tracked AppDelegate provides the React Native factory, the native plist points to Expo's built-in `EXExpoAppSceneDelegate` in single-scene mode, and Expo build properties retain `ios.enableSceneSupport: true`. This keeps existing HealthKit code, signing, and URL schemes intact. The release preflight now checks the scene configuration. Do not use `expo prebuild --clean` on this hand-maintained native project. Install the corrected TestFlight build and verify cold launch, foregrounding, and both auth deep links (while the app is closed and running) before expanding testing.

In EAS production environment configure public `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from the existing linked project. The production EAS build profile sets `EXPO_PUBLIC_API_BASE` to the hosted API URL above; remove any conflicting EAS production variable. If omitted, the mobile app derives it from the Supabase project. Never copy server keys. The local development .env can remain localhost; for local release preflight, override with real hosted URL.

```sh
EXPO_PUBLIC_API_BASE=https://bqsveejurodibwwutfaj.supabase.co/functions/v1/api/v1 npm --workspace apps/mobile run check:release
cd apps/mobile
eas build --platform ios --profile production
# After reviewing completed build and signing:
eas submit --platform ios --profile production
```

For the self-only beta, prefer a local Xcode archive; no paid EAS upgrade assumed. The tracked `apps/mobile/ios/.xcode.env` explicitly sets the hosted API URL for Release builds only (matching the EAS production profile); Expo reads the project's local public Supabase URL/key while embedding JavaScript. Debug keeps the local development endpoint.

```sh
# After preparing the updated branding/policy bundle, redeploy the API once.
npm run deploy:edge
curl --fail https://bqsveejurodibwwutfaj.supabase.co/functions/v1/api/v1/privacy

# Open the CocoaPods workspace, not the .xcodeproj or the duplicate ios directory.
open apps/mobile/ios/Lockstep.xcworkspace
```

In Xcode select the existing `Lockstep` scheme, app target, correct paid Apple Developer team and automatic signing; confirm the existing App ID has HealthKit enabled. Choose a generic iOS device destination, then Product → Archive. In Organizer inspect/validate the archive and choose Distribute App → TestFlight Internal Only. The installed app should display as Lockstep, with the original bundle ID; its App Store listing title is Lockstep: Step Challenges. In App Store Connect create a self-only Internal Testing group and add the processed build and your own eligible Apple account. An internal-only build cannot later be submitted to external testing or App Review; upload a new build for broader distribution. EAS build status and current free quotas must be checked before initiating a build. Test first on your own real iPhone (Apple Watch steps where available), with Wi-Fi disabled or away from your Mac. Verify multi-account flows by switching accounts or using a second device when custom SMTP is configured; broader two-device testing follows the self-only beta:
- Install via internal TestFlight; sign up with valid email, confirm, sign out/in; reset password. After all intended testers install the recovery-code-capable build, switch to the [code-only hosted recovery template](../supabase/templates/README.md#password-recovery-code-rollout) and test invalid, expired, reused, and fresh codes, resend and successful password change. Do not change signup confirmation.
- Authorize step-only Apple Health, compare today and weekly totals to Health, test denial, disconnected state and sync corrections. Never count missing data as zero; no raw samples should leave the device.
- Create two groups, join as second tester via code or full message, check both group directories, native sharing, daily/weekly rankings, member invite, owner-only settings, rename, rotate and leave.
- Confirm no Screen Time prompt or pretend notifications; the Progress tab replaces the Apps placeholder. Verify the privacy and support pages. Delete ONLY a disposable tester account; confirm auth login fails, steps/profile removed, remaining group ownership intact.
- Pull to refresh, foreground resume, network off/on; measure first-load latency. Check real server logs, Supabase quotas and deletion/backup behavior. Verify no accidental localhost endpoint on Release.
- Auth UX: verify keyboard dismissal by tapping blank space/dragging, Next/Go navigation, password visibility, sign-up validation, check-inbox state, and reset flow on a small iPhone. Apply hosted email subjects and templates separately using [the auth email instructions](../supabase/templates/README.md).
- Automatic step sync: with Apple Health connected, leave the app open for at least 10 minutes; confirm the last-sync timestamp advances without tapping Sync. Open the leaderboard after at least a minute, verify your own new totals, and keep it open to verify other users' already-uploaded totals update within a minute. Background/lock the phone and confirm no periodic uploads until return. Pull to refresh and stop syncing; ensure the latter prevents future uploads. Run `npm --workspace apps/mobile test` for scheduling and auth validation tests.

- Home and Progress update: deploy the updated Edge Function separately with `npm run deploy:edge` to enable 30-day saved history; verify 7-/30-day chart totals, missing versus measured zero, streaks, goal ring, group shortcuts and old-API fallback. No new database migration is required for this update. Validate on a signed real-device build.

- Moderation release candidate: validate the new database migration and rollback-only tests, then deploy the Edge Function and test the signed build for report/block/unblock flows, name filtering, guidelines and queue visibility. Assign an operator to review reports and contact support promptly. See [moderation runbook](MODERATION.md).

- External TestFlight requires beta review when applicable. Submit only after all checks pass and privacy metadata is reviewed.
