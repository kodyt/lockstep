# Lockstep authentication emails

Supabase Auth sends these messages directly. The application already calls its signup and password-recovery APIs; SMTP credentials do **not** belong in mobile code, the Edge Function, environment files, or Git.

## Configure Gmail for the internal beta

1. Sign in to the dedicated `lockstephelp@gmail.com` Google account.
2. Enable [2-Step Verification](https://myaccount.google.com/security), then create a unique [Google app password](https://myaccount.google.com/apppasswords), named `Lockstep Supabase SMTP`. Copy it directly into Supabase, not into the terminal, code, or chat.
3. In the [Lockstep project](https://supabase.com/dashboard/project/bqsveejurodibwwutfaj), go to Authentication → Emails → SMTP Settings (the authentication settings page). Enable custom SMTP and enter:

   | Field | Value |
   | --- | --- |
   | Sender email | `lockstephelp@gmail.com` |
   | Sender name | `Lockstep` |
   | Host | `smtp.gmail.com` |
   | Port | `587` (STARTTLS) |
   | Minimum interval per user | `60` seconds |
   | Username | `lockstephelp@gmail.com` |
   | Password | Google-generated app password (without display spaces) |

4. Save. Keep email confirmation enabled. Under Authentication → URL Configuration, preserve the existing `lockstep://auth/confirm` and `lockstep://auth/recovery` redirect URLs. Keep the current site URL and other unrelated settings unchanged.
5. Review Authentication → Rate Limits. Custom SMTP through the dashboard normally starts with 30 emails/hour. Keep this modest rate for the internal beta.
6. In Authentication → Emails → Templates, update the following subject and HTML source:

   | Template | Subject | Body |
   | --- | --- | --- |
   | Confirm sign up | Welcome to Lockstep — confirm your email | `confirmation.html` |
   | Reset password (existing link-only clients) | Reset your Lockstep password | `recovery.html` |
   | Reset password (code-capable clients; see rollout below) | Your Lockstep password reset code | `recovery-code.html` |

   Paste the entire HTML file into the source editor and save each one. On macOS, from the repository root:

   ```sh
   pbcopy < supabase/templates/confirmation.html
   # Paste in Confirm sign up and save; then copy the recovery template:
   pbcopy < supabase/templates/recovery.html
   ```

For the link-based templates, keep `{{ .ConfirmationURL }}` unchanged: Supabase generates the verification URL with the PKCE redirect for the current request. Open confirmation and legacy recovery links on the same iPhone where the request originated. Do not push the local Supabase config over production.

Custom SMTP removes the built-in sender's organization-member-only recipient restriction and enables custom templates. Gmail is adequate for low-volume internal testing but has separate sending limits, abuse controls and no transactional-email delivery guarantee. Before a public launch, consider a transactional provider with a verified domain, delivery monitoring, and appropriate abuse protections. Revoke and replace the app password if it is exposed or if Google revokes it after a password change.

## Password recovery code rollout

A recovery link is single-use. Email security scanners, prior clicks, and newer reset requests can invalidate it before the user reaches the application. The app now supports verifying a six-digit recovery code using Supabase's `verifyOtp` with type `recovery`, while keeping the legacy PKCE link handler. This does not change signup confirmation or the user's signin method.

**Do not switch the production template until a code-capable TestFlight build is installed and all intended testers have updated.** Older builds can only process links. Once upgraded:

1. Open Supabase Authentication → Emails → Templates → Reset password.
2. Set the subject to **Your Lockstep password reset code**.
3. From the repository root, copy the new code-only template:

   ```sh
   pbcopy < supabase/templates/recovery-code.html
   ```

4. Paste in the HTML/source editor and save. Keep `{{ .Token }}` unchanged. Do **not** include `{{ .ConfirmationURL }}` or `{{ .TokenHash }}` alongside the code; a prefetch of that verification URL could consume the same credential. Keep the existing email OTP length at six digits, matching the app and the checked-in local config.
5. On the updated app sign out, request recovery, enter the code from the newest email, set a new password and sign in again. Test wrong/expired/used codes, resend, cancellation, and no account enumeration. Confirmation emails continue to use the existing link template.

If older builds must still be supported, restore `recovery.html` and its original subject. The app accepts legacy links and will display a recovery-specific error when a link is invalid. Changing an email template is a hosted Auth dashboard action, not a migration or Edge Function deploy.

## Update the public support email

The API source defaults to `lockstephelp@gmail.com`, and both email templates and app-store listing documentation use it. Redeploy the API from the repo root with `npm run deploy:edge` to publish the new privacy/support contact. If a deployed `LOCKSTEP_SUPPORT_EMAIL` secret/override already exists, change it explicitly in Edge Functions → Secrets to the new public address (or remove the override). You do not need an SMTP password in Edge Function secrets. Verify:

```sh
BASE=https://bqsveejurodibwwutfaj.supabase.co/functions/v1/api/v1
curl --fail "$BASE/privacy"
curl --fail "$BASE/support"
```

Authentication email settings take effect independently of the API deployment or TestFlight build.

References: [Email templates](https://supabase.com/docs/guides/auth/auth-email-templates), [SMTP configuration](https://supabase.com/docs/guides/auth/auth-smtp), [Google app passwords](https://support.google.com/accounts/answer/185833), [Gmail sending limits](https://support.google.com/mail/answer/22839).

## Smoke test

- In TestFlight, sign up with a test email that has not been registered. Verify the sender, subject, branded message, and link; tap it on the originating iPhone and verify onboarding or sign-in.
- Sign out, choose Forgot password, verify the second branded email and enter the code (or open the legacy link if the old template is still deployed), set a new password, and sign in again.
- Check spam or junk if mail is delayed; inspect Supabase Auth logs for SMTP errors without sharing credentials or verification links.
- Avoid repeated requests in quick succession or deleting a real account merely to retest a confirmation email.
