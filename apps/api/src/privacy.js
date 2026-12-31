// No third-party assets, analytics or cookies on this public page.
export const SUPPORT_EMAIL = 'lockstephelp@gmail.com'

const introduction = 'Lockstep is a step competition app. This policy describes the MVP’s data practices.'
const sections = [
  ['What we collect', 'We collect an email address and account identifier for authentication, your chosen display name, group memberships and invitations, and daily step totals and dates that you authorize Lockstep to read from Apple Health. We do not collect raw HealthKit samples, routes, heart rate, or other Health data. The service uses limited operational logs for reliability and security.'],
  ['How we use your data', 'We use this information to authenticate accounts, synchronize step totals, display personal progress, calculate group rankings, administer groups, and operate and secure the service. Your email address is not shown on leaderboards. Your display name and aggregate daily and weekly step totals are visible to current members of groups you join. Members can share group invitation codes.'],
  ['Storage and sharing', 'Supabase provides authentication, database storage and API infrastructure. Information is transmitted over HTTPS in the released app. We do not sell Health data, use it for advertising or tracking, or upload it to iCloud. We share only the information necessary to provide the features you choose.'],
  ['Your choices and deletion', 'Health access is optional. You can stop uploading new totals in Profile and revoke access in Apple Health. Previously uploaded totals remain until you delete your Lockstep account. Leaving a group prevents continued access through that group but does not delete your personal history. To request permanent deletion of your Lockstep account and associated application data, use Delete account in Profile. Account deletion transfers any groups you own to remaining members or removes empty groups. It does not delete information from the Apple Health app. Service backups and logs may expire according to the provider’s retention periods.'],
]
const contact = email => typeof email === 'string' && /^[a-z0-9._+%-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email)
  ? email : SUPPORT_EMAIL

// Supabase's shared domains only serve plain text on public GET requests.
// Keep both formats derived from one policy so their content cannot drift.
export function privacyText(email) {
  return ['Lockstep Privacy Policy', introduction,
    ...sections.map(([heading, body]) => heading + '\n' + body),
    'Contact\nFor privacy questions or support, contact ' + contact(email) + '.'
  ].join('\n\n') + '\n'
}

export function privacyHtml(email) {
  const support = contact(email)
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Lockstep Privacy Policy</title><style>body{font:17px/1.65 system-ui,sans-serif;background:#0b1220;color:#f5f7fb;max-width:760px;margin:0 auto;padding:32px 24px}h1,h2{line-height:1.2}h2{font-size:21px;margin-top:32px}a{color:#6cf6b2}p,li{color:#d1d8e4}</style></head><body>
<h1>Lockstep Privacy Policy</h1>
<p>${introduction}</p>
${sections.map(([heading, body]) => `<h2>${heading}</h2><p>${body}</p>`).join('\n')}
<h2>Contact</h2><p>For privacy questions or support, contact <a href="mailto:${support}">${support}</a>.</p>
</body></html>`
}


// Accessible without an account, including for users who cannot sign in.
// Served as plain text so it renders correctly on Supabase shared domains.
export function supportText(email) {
  return [
    'Lockstep Support',
    'For questions, bug reports, or feature suggestions, email ' + contact(email) + '.',
    'Account access: Use Forgot password on the sign-in screen to request a password reset. Open the link on the same device that requested it.',
    'Step sync: In Profile, connect Apple Health and use Sync steps. Check Apple Health read permissions if totals are unavailable.',
    'Privacy and account deletion: In Profile, open Privacy policy, stop syncing, or choose Delete account. You can also contact us for assistance.',
    'When contacting support, include your app version and a description of the issue. Do not send passwords, verification links, access tokens, invitation codes, or sensitive health information.'
  ].join('\n\n') + '\n'
}
