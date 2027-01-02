# Lockstep: Step Challenges

**Move more, together.** Lockstep is an iOS-first app that turns everyday steps into friendly competition. Connect Apple Health, follow your own progress, and challenge friends in private groups.

> **Status:** Internal TestFlight development. The production API is deployed on Supabase, and the initial on-device login and Apple Health sync have been tested. The latest Home and Progress update is implemented in source and awaiting signed-build validation. The public App Store release has not yet been completed.

## Releases and roadmap

### Current beta — 0.1.0

The first TestFlight builds established the core experience:

- Email/password sign-up, email confirmation, sign-in, and password recovery with Supabase Auth.
- Optional, read-only Apple Health integration, including steps from compatible devices that contribute to Apple Health.
- Daily step totals, a daily goal, recent history, and streaks.
- Private groups with invitation codes, native sharing, daily and weekly leaderboards, owner settings, and member management.
- Foreground step sync on launch/resume, leaderboard entry, and approximately every ten minutes while the app is active; manual sync and leaderboard refresh are also available.
- In-app privacy policy, support information, sync controls, and account deletion.
- Production Supabase Edge Function, versioned database migrations, GitHub Actions migration workflow and Xcode Cloud builds.

### 1.0 — first public release (in development)

**Home and Progress update — implemented, pending release testing**

- Redesigned Home dashboard with today's step total, daily goal ring, remaining steps, weekly totals, and group ranking shortcuts.
- Dedicated Progress tab with 7- and 30-day charts, daily history, period totals, averages, personal bests, and goal streaks.
- Clear loading, missing-data, and Apple Health sync states. The new 30-day history requires the updated Edge Function; the app supports the previous 7-day response until that deployment.
- Profile focuses on account settings, Health permissions and privacy instead of duplicating the history view.

**Next: social competition**

- Improve the group directory and leaderboard presentation, competition context, and invitations.
- Refine ranking, progress comparisons, member interactions, and empty/error states.

**Then: App Store readiness**

- Validate the signed build on real devices, including fresh installation, authentication email and recovery, step sync, multiple accounts, groups, and account deletion.
- Review-specific safety is implemented in source: report members/groups, mutual blocking, name filtering, a moderator queue and community guidelines. Pending database, API and signed-build validation.
- Verify privacy and support links, privacy declarations, review credentials, screenshots, and the final App Store submission.

The 1.0 label describes the planned public release; the current native marketing version remains 0.1.0 until release versioning is updated.

### 1.1 — planned expansion

| Feature | Planned scope |
| --- | --- |
| [Screen Time blocking and step-based unlocking](https://github.com/kodyt/lockstep/issues/1) | Opt-in app shielding and step-based access, subject to Apple entitlement approval. |
| [Native background HealthKit sync](https://github.com/kodyt/lockstep/issues/2) | More timely step totals when the app is closed, subject to iOS scheduling. |
| [Push notifications and reminders](https://github.com/kodyt/lockstep/issues/3) | Optional, friendly goals and challenge updates. |
| [Home Screen widgets](https://github.com/kodyt/lockstep/issues/4) | Glanceable daily step and goal progress. |
| [Garmin integration](https://github.com/kodyt/lockstep/issues/5) | Evaluate supported Garmin data access and avoid duplicate steps. |
| [Group emoting and reactions](https://github.com/kodyt/lockstep/issues/6) | Lightweight encouragement with curated reactions, not free-text chat. |
| [Custom challenge durations](https://github.com/kodyt/lockstep/issues/7) | Group challenges with configurable start and end dates. |

See the [detailed 1.1 backlog](docs/VERSION_1_1_BACKLOG.md) and [GitHub issues](https://github.com/kodyt/lockstep/issues). These features are planned, not available in the current beta. Release scope may change based on testing, entitlement availability, and feedback.

## Technology and architecture

| Layer | Implementation |
| --- | --- |
| iOS app | React Native, Expo development client, React Navigation |
| Step tracking | Native Swift HealthKit bridge; aggregate daily step totals |
| Authentication | Supabase Auth, email/password and PKCE |
| API | Express, locally or packaged as a Supabase Edge Function |
| Data | Supabase PostgreSQL, RLS and transactional RPCs |
| Delivery | Xcode Cloud / TestFlight; GitHub Actions for database migrations |

The mobile app uses Supabase Auth directly, then calls the API with the authenticated user's access token. Application data is accessed through the server, not directly with a privileged key from the mobile app. HealthKit access is optional and read-only; only daily step aggregates are uploaded.

## Development

Start with the **[Developer and AI contributor guide](docs/DEVELOPMENT.md)** for architecture, local setup, feature boundaries, implementation conventions, validation, and safe deployment workflows.

Other references:

- [Testing and CI quality gates](docs/TESTING.md)
- [Production release and TestFlight checklist](docs/RELEASE.md)
- [Supabase migration and Edge Function deployment](supabase/README.md)
- [Authentication email templates and SMTP configuration](supabase/templates/README.md)
- [App Store listing and review preparation](docs/APP_STORE_LISTING.md)
- [Moderation workflow and release checks](docs/MODERATION.md)

## Support

For questions or privacy requests, contact [lockstephelp@gmail.com](mailto:lockstephelp@gmail.com). The app provides privacy and account deletion controls from Profile.
