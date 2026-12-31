// Recovery uses the auth service directly. Never log OTPs, verification URLs,
// request bodies or returned sessions.
const RECOVERY_REDIRECT = 'lockstep://auth/recovery'
export const RECOVERY_RESEND_MS = 60 * 1000

export const normalizeRecoveryCode = value => value.replace(/\s/g, '')
export const isValidRecoveryCode = value => /^\d{6}$/.test(normalizeRecoveryCode(value))

export async function requestPasswordRecovery(auth, email) {
  const { error } = await auth.resetPasswordForEmail(email.trim(), { redirectTo: RECOVERY_REDIRECT })
  if (error) throw error
}

export async function verifyPasswordRecovery(auth, email, code) {
  const token = normalizeRecoveryCode(code)
  if (!isValidRecoveryCode(token)) throw new Error('Enter the six-digit code.')
  // This verification is scoped to password recovery; it is NOT a signup
  // or magic-link sign-in request and does not create a new account.
  const { data, error } = await auth.verifyOtp({ email: email.trim(), token, type: 'recovery' })
  if (error) throw error
  if (!data?.session) throw new Error('Unable to establish a recovery session.')
  // Supabase emits PASSWORD_RECOVERY after saving the authenticated session.
  // App.js handles that event and shows the password form instead of Home.
  return data
}

export function recoveryErrorMessage(error, action) {
  switch (error?.code) {
    case 'otp_expired':
    case 'otp_disabled':
    case 'flow_state_expired':
    case 'flow_state_not_found':
      return 'This recovery code is invalid, expired, or already used. Request a new email and enter the latest code.'
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      return 'Too many attempts. Wait a few minutes before trying again.'
    case 'email_address_not_authorized':
      return 'This address cannot receive recovery emails right now. Contact Lockstep support.'
    default:
      if (action === 'verify') return 'Could not verify the recovery code. Check the latest email and try again, or request a new code.'
      if (action === 'send') return 'Could not send a recovery email. Please try again.'
      return 'Could not reset your password. Please try again.'
  }
}

// Supabase can return a verification error in the query or fragment of a
// callback. Accept only our exact callbacks and never treat arbitrary URL
// tokens as authenticated sessions. Only a PKCE code can be exchanged here.
export function parseAuthenticationCallback(url) {
  if (typeof url !== 'string') return null
  const match = /^lockstep:\/\/auth\/(confirm|recovery)(?:\?([^#]*))?(?:#(.*))?$/.exec(url)
  if (!match) return null
  const [, kind, query = '', fragment = ''] = match
  const params = parseFields(query)
  const fragmentParams = parseFields(fragment)
  if (!params || !fragmentParams) return { kind, errorCode: 'invalid_callback' }
  if (params.has('error') || params.has('error_code') || fragmentParams.has('error') || fragmentParams.has('error_code')) {
    return { kind, errorCode: params.get('error_code') || fragmentParams.get('error_code') || 'invalid_callback' }
  }
  const code = params.get('code')
  if (!code || fragmentParams.has('code')) return { kind, errorCode: 'invalid_callback' }
  return { kind, code }
}

function parseFields(value) {
  try {
    const fields = new Map()
    for (const part of value.split('&')) {
      if (!part) continue
      const i = part.indexOf('=')
      const key = decodeURIComponent((i === -1 ? part : part.slice(0, i)).replace(/\+/g, ' '))
      const val = decodeURIComponent((i === -1 ? '' : part.slice(i + 1)).replace(/\+/g, ' '))
      if (fields.has(key)) return null
      fields.set(key, val)
    }
    return fields
  } catch {
    return null
  }
}

export function authenticationCallbackError(kind, errorCode) {
  if (kind === 'recovery') {
    if (['otp_expired', 'flow_state_expired', 'flow_state_not_found'].includes(errorCode)) {
      return 'This password reset link has expired or already been used. Choose Forgot password to request a new recovery email.'
    }
    return 'Could not open the password reset link. Choose Forgot password and use the recovery code in the latest email, if provided.'
  }
  return 'This confirmation link could not be opened. Request a new link on this device.'
}
