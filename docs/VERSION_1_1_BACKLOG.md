# Lockstep 1.1 feature backlog

Release 1.0 remains a focused step competition app. The Home and Progress update is implemented and awaiting signed-build validation. Finish social competition improvements and App Store review readiness before implementing these 1.1 features.

## [v1.1] Screen Time app blocking and step-based unlocking

Tracking: [#1](https://github.com/kodyt/lockstep/issues/1).

Bring back the original Lockstep concept: users voluntarily choose apps to shield and earn access as they move.

- [ ] Confirm Family Controls distribution entitlement approval; design a native Screen Time implementation using FamilyControls, ManagedSettings, and DeviceActivity where appropriate.
- [ ] Let users explicitly opt in, select apps/categories, choose step-based unlock rules, and disable blocking at any time.
- [ ] Establish predictable unlock/reset behavior for local calendar days, step corrections, permission revocation, logout, and offline use. Avoid uploading private app selections.
- [ ] Provide a safe manual override and recovery path. Test on physical iPhones, including permission denial and revoked authorization.
- [ ] Update entitlement, onboarding, privacy, and App Store disclosure requirements before release.

## [v1.1] Native background HealthKit synchronization

Tracking: [#2](https://github.com/kodyt/lockstep/issues/2).

Improve step freshness when Lockstep is not open, preserving explicit per-account/device consent.

- [ ] Investigate HealthKit background-delivery entitlement, observer queries, and bounded anchored/aggregate reads.
- [ ] Upload only aggregate day totals using authenticated, idempotent sync; prevent overlapping uploads, cross-account leakage, and uploads after disconnect/logout.
- [ ] Persist last successful sync and recover gracefully after offline, lock, or suspension.
- [ ] Verify on physical devices, including revoked permission and background delivery eligibility. Be honest that iOS controls timing; do not promise fixed background intervals.

## [v1.1] Push notifications and friendly reminders

Tracking: [#3](https://github.com/kodyt/lockstep/issues/3).

Add optional, supportive reminders and group challenge updates.

- [ ] Request notification permission in context; allow users to disable each reminder type and set quiet hours.
- [ ] Implement authenticated device-token registration, rotation, and deletion, plus reliable server jobs for relevant notifications.
- [ ] Start with goal reminders and weekly challenge summaries. Avoid excessive or shaming messages, sensitive details on the lock screen, and duplicate notifications.
- [ ] Test delivery, time zones, disabled permissions, logout/deletion, and delivery failures. Update privacy disclosures.

## [v1.1] Home Screen widgets

Tracking: [#4](https://github.com/kodyt/lockstep/issues/4).

Show today's step progress at a glance in native iOS widgets.

- [ ] Build small and medium WidgetKit variants with a step total, optional goal progress, last-updated state, and tap-through to Lockstep.
- [ ] Share only minimal authorized aggregates with the widget via an appropriately secured local App Group; do not store health data in iCloud.
- [ ] Respect logout, disconnect, permission changes, stale data, and system-controlled timeline refresh limits.
- [ ] Test device sizes, privacy/redaction behavior, snapshots, and App Store extension signing.

## [v1.1] Garmin integration

Tracking: [#5](https://github.com/kodyt/lockstep/issues/5).

Investigate and implement a supported route for users who track steps with Garmin devices.

- [ ] Document existing Garmin Connect → Apple Health compatibility and gaps; assess Garmin Health API eligibility, requirements, terms, and costs before committing to direct integration.
- [ ] If an authorized direct integration is available, design explicit OAuth/consent, disconnect/revocation, secure token storage and aggregate step ingestion.
- [ ] Prevent double counting when Apple Health and Garmin report the same activity; define source precedence, timezone boundaries, and corrections.
- [ ] Test with a real Garmin account/device and update data collection disclosures. Keep Apple Health-only sync working.

## [v1.1] Custom challenge durations

Tracking: [#7](https://github.com/kodyt/lockstep/issues/7).

Allow private groups to create challenges with configurable start and end dates.

- [ ] Define permissions, date boundaries/timezone, inclusive dates, and active/completed challenge states.
- [ ] Add additive versioned migrations, authenticated server endpoints, and migrations/tests for private memberships; preserve existing daily/weekly leaderboards.
- [ ] Build a creation flow, challenge detail and progress, history, and final results including ties and missing data.
- [ ] Test overlaps, timezone edges, late join/leave behavior, corrections, cancellation, and unauthorized access.

## [v1.1] Group emoting and reactions

Tracking: [#6](https://github.com/kodyt/lockstep/issues/6).

Let members encourage each other with a small curated set of reactions rather than chat.

- [ ] Define a limited selection (e.g. clap, celebrate, fire, encouragement) attached to eligible group results or member entries; no free-text messages.
- [ ] Require current group membership on the server, with idempotent add/remove, sensible rate limits, and only necessary aggregate/reaction data.
- [ ] Design a lightweight reaction UI with counts and visibility rules; respect blocking, member removal, and account deletion.
- [ ] Test permissions, duplicates, offline retries, abuse limits, and moderation behavior. Update privacy/review documentation as needed.
