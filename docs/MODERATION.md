# Lockstep community safety and moderation

The initial 1.0 safety system covers private step groups, not public feeds or messaging. Reports never automatically punish users.

## In-app behavior

- **Report a member:** Open a group leaderboard, tap the options button next to another member, and choose Report member. Select a reason and optionally add up to 300 characters of context. The server verifies current shared membership; duplicate pending reports for the same reporter, group and target are deduplicated. Up to ten new reports per reporter per rolling 24 hours are allowed.
- **Report a group:** Open group settings (membership options for nonowners) and select Report group.
- **Block a member:** Choose Block member in leaderboard member options and confirm. The backend hides both accounts' names, IDs, daily/weekly totals and ranks from each other's leaderboards; ranks and visible member counts are calculated after filtering. A blocked owner's ID is redacted in group details. New joins to a group with a blocked relationship are prevented without exposing who blocked whom. Existing shared memberships and group names remain; anyone can still leave. Personal step history is unaffected. A successful block refreshes the initiating device's views; other devices reflect the change on their next data refresh.
- **Unblock:** Profile → Safety shows only the people the current user blocked. Tap Unblock and confirm. If both users blocked one another, both blocks must be removed for visibility to return.
- **Name filtering:** Signup, profile editing, group creation and group renaming use the same pure name validation logic as the API. Existing inappropriate names are rendered as Member or Private group without silently modifying stored names. The filter handles a limited set of clear objectionable words and common obfuscations, primarily in English, and can have misses or false positives. Manual moderation is required.
- **Community guidelines:** Public at `/v1/community-guidelines` and linked on sign-in/signup and Profile. Users are informed when creating an account that they must follow the guidelines. Support: `lockstephelp@gmail.com`.

## Operator review queue

Open the [Lockstep Supabase dashboard](https://supabase.com/dashboard/project/bqsveejurodibwwutfaj), go to **Table Editor → public → moderation_reports**, filter for `status = pending`, and sort by `created_at` ascending. Only authorized project operators may access these records.

A read-only SQL Editor query is also available:

```sql
select id, created_at, reason, reported_name, details,
       reporter_id, target_user_id, group_id, status
from public.moderation_reports
where status = 'pending'
order by created_at asc;
```

A null `target_user_id` denotes a group report. Other reports identify a user in the referenced group. Names are captured server-side at report time. No HealthKit totals, invite codes, tokens or account emails are required to review reports. Free-text details may contain sensitive or abusive material; keep them private and never copy them into public tickets, logs or chat.

**Before releasing, assign an operator to check the queue regularly (at least daily is recommended), monitor support email and respond promptly.** The MVP does not send new-report notifications or provide a separate admin web app.

### Resolve or escalate

1. Review the report and compare its snapshot with the current target record. Investigate only information necessary to resolve the concern. Do not identify the reporter to the reported member.
2. Consider replacing offensive names with a neutral compliant name. For severe or repeat concerns, review the account in Supabase Authentication and consider suspension and session-revocation options; these are manual administrative actions. Confirm group IDs carefully before removing an abusive group, as removal cascades group memberships and its report records but not personal step history.
3. After reviewing, update `status` to `reviewed`, `actioned`, or `dismissed` and set `reviewed_at` at the same time. Add an optional short `resolution`.
4. Handle appeals from the support inbox. Do not expose reporter identity or private evidence. Retain reports only as long as necessary; decide and document a retention policy before public release.

Do not grant anon/authenticated users access to the moderation tables or RPCs. The service role can submit reports but cannot resolve/delete them; administrative review happens via the existing privileged dashboard. Account deletion cascades user blocks in both directions and associated reports, and group deletion removes its reports.

## Deploy and validate

1. Apply and test the new timestamped `supabase/migrations/20261231000000_moderation.sql` in a separate development database, with the baseline already applied. Run the rollback-only [moderation](../apps/api/supabase/tests/moderation_smoke.sql), [group](../apps/api/supabase/tests/groups_smoke.sql), and [account deletion](../apps/api/supabase/tests/account_deletion_smoke.sql) smoke tests. Do not replay the baseline against an existing production project.
2. After local review, push to `main` only when ready to deploy a production migration. Check [GitHub Actions](https://github.com/kodyt/lockstep/actions) for a successful migration and confirm the remote version was recorded.
3. From the linked production repo, deploy the updated Edge Function with `npm run deploy:edge`. Check public health, privacy, support and community guidelines; verify protected moderation routes return HTTP 401 unauthenticated.
4. Install the corresponding Xcode Cloud TestFlight build. With two disposable accounts, create and join a private group, report a user and group, confirm private queue entries/deduplication, block/unblock and compare both daily and weekly rankings, test new group invitations and persistence after relaunch, check inappropriate and legitimate names, and verify account deletion cleanup using disposable test accounts only. Verify recovery codes separately.
5. Confirm metadata and screenshots reflect the real app, privacy declarations include moderation information as applicable, and include report/block/unblock instructions, public guidelines and a reachable support email in App Review notes.

Public guidelines URL after deployment: https://bqsveejurodibwwutfaj.supabase.co/functions/v1/api/v1/community-guidelines
