# Lockstep

An iOS-first Expo/React Native app for Apple Health step tracking and private
group leaderboards. Screen Time integration remains in the prototype; the
social step-tracking MVP is the priority.

## Architecture

- `apps/mobile`: React Native (Expo development build), native Swift HealthKit,
  Supabase Auth for email/password accounts.
- `apps/api`: Express API. All data routes require a Supabase access token;
  the API verifies it and derives identity from the authenticated user.
- `apps/api/supabase/schema.sql`: PostgreSQL schema and repeatable Phase 1
  migration, including private group invitations, database access restrictions,
  and Phase 2 synchronization timestamps.

The mobile app talks directly to Supabase only for Auth. Application data goes
through Express using the server-only Supabase service-role key. Do not put
that key in the mobile app, commit it, or use it to test from an untrusted client.

## 1. Restore or create a free Supabase project

Use the [Supabase dashboard](https://supabase.com/dashboard). Restore the old
project if it is paused and still restorable, or create a new Free project if
it is no longer available. Keep existing data if restoring; do not drop tables.

In the project's SQL editor, run the entire
[`apps/api/supabase/schema.sql`](apps/api/supabase/schema.sql). It creates
missing tables, adds an invitation secret to existing groups, enables RLS,
revokes direct application-table access from the anonymous/authenticated roles,
and grants the API role access. **Existing profiles containing an email in their
display name are changed to "Member" for privacy.** Take a backup of any data
you need before making schema changes. Do not run `seed.sql` for your actual
MVP: its demo accounts have no associated Supabase Auth identities.

Free Supabase projects can pause after approximately one week of low database
activity; an active project is not guaranteed to stay online on the Free plan.
See [pricing](https://supabase.com/pricing) and
[project pausing](https://supabase.com/docs/guides/platform/free-project-pausing).

## 2. Configure authentication

In Supabase Authentication settings:

- Enable the Email provider (email/password).
- Keep email confirmation enabled for a real-user test or release.
- Under URL configuration, add these exact redirect URLs:
  - `lockstep://auth/confirm`
  - `lockstep://auth/recovery`
- Use the standard confirmation and password-recovery email link templates
  (with the confirmation URL), not the old one-time-code-only template.
- Configure [custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp) before
  inviting friends. Supabase's built-in email sender is restricted to project
  team addresses and is meant for testing only. Use a suitable provider's
  free allowance if available; no paid service is required by the code.

Email verification and recovery use PKCE. Open the emailed link on the same
device that submitted the request; the app has the locally stored verifier.
Password recovery opens a dedicated password form, then signs the user out.

## 3. Configure and run locally

Install dependencies from the repo root if not already installed:

```bash
npm install
```

Copy the examples only if the corresponding `.env` does not already exist.
If restoring or creating a Supabase project, update both files with the same
project's URL and their respective keys.

`apps/api/.env` (server only):

```dotenv
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-server-only-key
SUPABASE_PUBLISHABLE_KEY=your-publishable-key
PORT=4000
```

`apps/mobile/.env` (only publishable/anon credentials):

```dotenv
EXPO_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
EXPO_PUBLIC_API_BASE=http://localhost:4000/v1
```

Both `.env` files are ignored by Git. Never use a service-role key in the
mobile env. On a physical iPhone, replace `localhost` in the API base with your
Mac's LAN IP (both devices on the same network). Use HTTPS for deployed APIs.

First verify that the server credential can read the application schema. This is a read-only check and does not print secrets or user records:

```bash
npm --workspace apps/api run check:db
npm run dev:api
```

If login succeeds but the profile fails to load, a database check returning 401
usually indicates an incorrect server secret key; 42501 indicates insufficient
privileges; PGRST205 or 42P01 indicates a missing/unexposed table. Confirm the
keys belong to the same project and apply the schema without disabling RLS.

Start Metro and use your existing iOS development build, or build it:

```bash
npm run dev:mobile
# In a separate terminal if a new native build is needed:
npm run ios:mobile
```

HealthKit requires a physical iPhone for real activity data; do not rely on
Expo Go for the custom native module. No additional dependency was introduced
for Phase 1.

## 4. Phase 1 verification

Run the API authorization tests locally without a Supabase project:

```bash
npm --workspace apps/api test
```

The test suite exercises real Express routes in process using an in-memory
Supabase double. It covers token checks, spoofed identity, profile provisioning,
private leaderboards, owner-only app mutations, display-name privacy,
secret invitation-based group joins, idempotent health uploads, invalid dates,
missing data and cross-account isolation. It does not test hosted RLS or real Auth.

Once Supabase is running, test these manually:

- Sign up with a display name, confirm the email on the same phone, and log in.
- Restart the app and verify the session and profile persist.
- Change the display name in Profile and restart the app.
- Log out, register/log into a second account, and ensure it has a separate
  profile and no access to the first account's private data.
- From signed out, request a password reset, open the link, set a new password,
  and verify the new password works.
- Stop the local API and confirm the app shows an error rather than demo data.
- Verify the SQL security setup with the Supabase role/RLS tooling: direct
  anonymous or authenticated application-table access must be denied.
- Confirm authenticated API calls work and an unauthenticated request to
  `/v1/me` receives HTTP 401.

Public API: `GET /v1/health`.

Protected API (bearer access token required):

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/v1/me` | Idempotently provision/load the verified user's profile |
| PATCH | `/v1/me` | Set display name |
| GET | `/v1/profile` | Personal stats |
| GET | `/v1/dashboard` | Personal dashboard |
| GET | `/v1/steps/today` | Personal stored step total |
| POST | `/v1/steps/sync` | Replace up to 7 local-calendar daily totals (verified user only) |
| POST | `/v1/steps` | Retired legacy manual increments (HTTP 410) |
| GET | `/v1/groups` | Own memberships; invite secret shown only to owners |
| POST | `/v1/groups` | Create a group and owner membership |
| POST | `/v1/groups/join` | Join with `{ "inviteCode": "..." }` |
| GET | `/v1/leaderboard?scope=daily&groupId=...` | Group-member-only leaderboard |

`POST /v1/users/ensure` and `POST /v1/groups/:id/join` remain compatibility
routes but require a valid access token, and group join requires the secret.
There is no global leaderboard or public users endpoint.

## 5. Phase 2: Apple Health synchronization

**Existing Supabase installations:** re-run the complete `schema.sql` or apply
this additive migration in the SQL editor before running the new code:

```sql
alter table public.steps add column if not exists updated_at timestamptz;
```

Rebuild the native development client (the previous build lacks the new Swift
bridge methods):

```bash
npm run ios:mobile
```

Then sign in, connect Apple Health in onboarding, Home or Profile, and allow
step read permissions. Screen Time authorization is not needed. Lockstep
requests only step count, excludes samples marked as manually entered, and
uses HealthKit daily aggregate queries aligned to device-local calendar days.
Only daily dates and integer totals are sent, not raw health samples. In the
MVP, connection consent is stored per account on that device; use one iPhone
per account. A different account must explicitly opt in. Opening the app,
returning to the foreground and manual Sync steps trigger recent history sync.
No background network synchronization is promised.

The authenticated API verifies 1–7 unique dates within the local seven-day
window and upserts by `(user_id, date)` as absolute totals. Corrections replace
the old total, and retries do not add steps. The most recent upload wins, so
simultaneous uploads from multiple devices are not yet reconciled. Historical
manual-source rows remain in the database but are excluded from HealthKit
history and leaderboards. This is not cryptographic proof of physical steps:
a modified client could claim a false total. Anti-cheat is a later concern.

HealthKit deliberately does not reveal denied read permission. An empty
query displays no data and does not overwrite previously saved totals with
zero. Turning off Sync on this device stops uploads; it does not erase previous
data or revoke OS-level permissions. Privacy/deletion controls are release work.

Test on a physical iPhone with real step history:

- Connect Apple Health and verify today and the last seven days in Profile.
- Sync twice and confirm there is still at most one row per account/date.
- Walk, return to the app, and confirm the latest total updates (not increments).
- Deny permissions or use a simulator without samples: no fake totals upload.
- Stop syncing or sign out; verify uploads stop. Another account must opt in.
- Confirm another account cannot submit or read your individual step history.

For a simulator, signup/login and the empty HealthKit state can be tested, but
real HealthKit data and the physical-device build require device verification.

## MVP progress and hosting

- Phase 1: auth, identity enforcement, database restrictions, private group
  access and profile management implemented; simulator login establishes a
  session and verifies its token, but live database profile retrieval is pending.
- Phase 2: HealthKit authorization independent of Screen Time, daily total
  upserts, step history and device-to-server sync implemented; native rebuild,
  live schema migration and physical-device verification pending.
- Phase 3: group create/join/share/leave UI.
- Phase 4: group leaderboard, date/ranking correctness and refresh.
- Phase 5: deployment, privacy, account deletion and TestFlight.

The backend runs locally for development at no additional cost. A remotely
accessible API is still required before friends can use the app away from your
local network. We can evaluate Supabase Edge Functions or a suitable free
Express host before release. Free hosting has availability/usage limits and
should not be presented as guaranteed uptime.
