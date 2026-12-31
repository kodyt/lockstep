# Lockstep: Step Challenges — App Store Connect draft

Use these values for the existing App Store Connect record. This is a draft for the actual MVP, not a description of a future Screen Time release. Internal TestFlight does not need a complete public store listing; complete the remaining review requirements before submitting to the App Store.

## App information

| Field | Value |
| --- | --- |
| Name | Lockstep: Step Challenges |
| Subtitle | Compete with friends |
| Primary language | English (U.S.) |
| Primary category | Health & Fitness |
| Bundle ID (unchanged) | com.kt2102.lockstep |
| SKU (unchanged) | LOCKSTEP-IOS |
| Initial version / build | 0.1.0 / 1 (increment build if already uploaded) |
| Copyright (if publishing as an individual) | 2026 Kody Takada |
| Price | Free (proposed; confirm before public release) |

## URLs

- Privacy policy: https://bqsveejurodibwwutfaj.supabase.co/functions/v1/api/v1/privacy
- Support URL: https://bqsveejurodibwwutfaj.supabase.co/functions/v1/api/v1/support
- Support email: lockstephelp@gmail.com
- Community guidelines: https://bqsveejurodibwwutfaj.supabase.co/functions/v1/api/v1/community-guidelines (after updated API deployment)
- User privacy choices URL (optional): leave blank or link the privacy policy, which describes permissions, sync, and account deletion.
- Marketing URL (optional): leave blank until a marketing site exists.

The new support URL is implemented locally and requires an Edge Function redeployment. The privacy policy and support page intentionally use plain text on Supabase's shared HTTPS domain. Verify both publicly, without login, before saving them in App Store Connect.

```sh
npm run deploy:edge
BASE=https://bqsveejurodibwwutfaj.supabase.co/functions/v1/api/v1
curl --fail "$BASE/privacy"
curl --fail "$BASE/support"
curl -i "$BASE/me" # expected HTTP 401 without a session
```

## Promotional text

Turn everyday movement into friendly competition. Sync with Apple Health, track your progress, and compare daily and weekly step totals with friends.

## Description

Make every step count — together.

Lockstep turns your daily walks into friendly competition. Connect Apple Health, track your step totals, and create or join private groups to see how you and your friends are doing.

MOVE AT YOUR OWN PACE
- See today's step count and progress toward your daily goal.
- View your recent step history, streaks, and personal records.
- Sync daily step totals from Apple Health, including compatible devices that write steps there.

COMPETE WITH FRIENDS
- Create private groups and invite friends with a shareable code.
- Compare daily and weekly leaderboards.
- Manage your group memberships and invitations.

YOUR DATA, YOUR CHOICE
- Apple Health access is optional and read-only.
- Your display name and shared step totals are visible to current members of the groups you join.
- Stop syncing or delete your account from Profile, and manage read permissions in Apple Health.

Lockstep is designed for friendly step challenges and everyday motivation.

## Keywords

walking,pedometer,fitness,leaderboard,activity,daily goals,streaks,accountability

Do not advertise Screen Time blocking or app unlocking in this version: these capabilities are planned for a future release.

## App privacy (draft, confirm before publishing)

Select Yes, we collect data. Review third-party partner/SDK collection and service retention before making final declarations. The current privacy manifest declares the following linked-to-user, non-tracking categories for app functionality:

- Contact Info: Name (display name), Email Address.
- Health & Fitness: Health and Fitness (daily totals from Apple Health).
- Identifiers: User ID.
- User Content: Other User Content (group names, related invitation/group information and optional safety report text). Review linked block/report relationships and moderation activity against the current Apple privacy questionnaire and archive privacy manifest.

No advertising, tracking, analytics SDK, payments, GPS routes, or raw HealthKit samples are intended. Check whether operational logs and the final archive privacy report require additional diagnostics or other declarations. Do not mark unverified categories as definitively uncollected. Complete the current Apple age-rating questionnaire truthfully: group names and display names are user-generated; private groups and invitation codes exist; no in-app text chat, gambling, or advertising is implemented. Apple determines the rating.

## Screenshot plan (public listing)

Capture the actual release or equivalent development UI with a disposable/demo account and non-sensitive data. Do not fabricate screens, advertise unavailable future features, or expose real member identities, invitation codes, passcodes, or other personal data.

Recommended screenshot order:
1. Today dashboard — daily goal and progress.
2. Group leaderboard — daily rankings.
3. Weekly leaderboard — week-to-date comparison.
4. Group directory — private groups and create/join actions.
5. Progress — step history and streaks.

Apple's [current screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/) list required device sizes; check the actual Media Manager in App Store Connect. For practical coverage, use:
- iPhone 15 Pro simulator (1179 × 2556 px portrait) or iPhone 16/17 Pro (1206 × 2622).
- iPhone 16 Pro Max simulator (1320 × 2868 px portrait) for large display.
- Version 1.0.0 targets iPhone only. Native iPad screenshots are not required after the new iPhone-only archive is selected in App Store Connect.

Capture PNGs using Simulator's Cmd+S, or from the repo root with **one simulator booted**:
```sh
mkdir -p docs/app-store-screenshots
xcrun simctl status_bar booted override --time "9:41" --dataNetwork wifi --wifiMode active --wifiBars 3 --batteryState unplugged --batteryLevel 100
# With the real app open on each desired screen:
xcrun simctl io booted screenshot docs/app-store-screenshots/01-today.png
# Repeat for the other screens and device sizes with unique filenames.
xcrun simctl status_bar booted clear
```

Verify image dimensions and alpha channel using `sips -g pixelWidth -g pixelHeight -g hasAlpha <file>`. Confirm the uploaded archive targets iPhone only before omitting tablet screenshots. If native iPad support is added in a later release, capture and test the actual iPad UI. Do not crop or stretch a smaller device's screenshot to imitate a different device.

## TestFlight and public App Review

For internal TestFlight, create the Internal QA group and invite only your own App Store Connect user. In What to Test, enter:

> Verify signup and password recovery on the same device, Apple Health sync, app behavior over cellular data, private group creation and joining, daily/weekly leaderboards, Progress history, and privacy/support links. Test account deletion only with disposable accounts.

For eventual public App Review, provide working review credentials in Apple's secure review form, ensure custom SMTP sends to external addresses, review content/age-rating and export compliance answers, and verify the policy, support URL, native Apple Health permission, and account deletion using an actual signed release. Do not put review passwords or secrets in this repo or public description. Once deployed and tested, provide reviewer instructions for report/block member from leaderboard options, Report group from group settings, unblock from Profile → Safety, and Community guidelines. Explain private reporting and operator review; see [moderation runbook](MODERATION.md).

References: [Platform-version metadata](https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information/), [App privacy](https://developer.apple.com/help/app-store-connect/manage-app-information/manage-app-privacy/), [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/).
