import test from 'node:test'
import assert from 'node:assert/strict'
import { AuthClient } from '@supabase/supabase-js'
import {
  authenticationCallbackError,
  isValidRecoveryCode,
  normalizeRecoveryCode,
  parseAuthenticationCallback,
  recoveryErrorMessage,
  requestPasswordRecovery,
  verifyPasswordRecovery
} from '../src/services/passwordRecovery.js'

test('recovery code validates six digits and preserves leading zeroes', () => {
  assert.equal(normalizeRecoveryCode(' 01 2345 '), '012345')
  assert.equal(isValidRecoveryCode(' 012345 '), true)
  for (const value of ['', '12345', '1234567', '12345a', '-12345']) {
    assert.equal(isValidRecoveryCode(value), false)
  }
})

test('requests recovery for the intended address and preserves the legacy redirect', async () => {
  const auth = {
    async resetPasswordForEmail(email, options) {
      assert.equal(email, 'test@example.com')
      assert.deepEqual(options, { redirectTo: 'lockstep://auth/recovery' })
      return { error: null }
    }
  }
  await requestPasswordRecovery(auth, ' test@example.com ')
})

test('verifies only a recovery OTP, never a sign-in or signup token', async () => {
  const data = { session: { user: { id: 'user' } } }
  const auth = {
    async verifyOtp(params) {
      assert.deepEqual(params, { email: 'test@example.com', token: '012345', type: 'recovery' })
      return { data, error: null }
    }
  }
  assert.equal(await verifyPasswordRecovery(auth, ' test@example.com ', ' 012345 '), data)
})

test('invalid code or failed verification cannot establish a recovery session', async () => {
  let called = false
  const auth = { async verifyOtp() { called = true; return { data: null, error: { code: 'otp_expired' } } } }
  await assert.rejects(() => verifyPasswordRecovery(auth, 'test@example.com', '123'), /six-digit/)
  assert.equal(called, false)
  await assert.rejects(() => verifyPasswordRecovery(auth, 'test@example.com', '123456'), { code: 'otp_expired' })
  assert.equal(called, true)
  await assert.rejects(() => verifyPasswordRecovery({ async verifyOtp() { return { data: {}, error: null } } }, 'test@example.com', '123456'), /recovery session/)
})

test('callback accepts only known PKCE URLs and detects errors in query or fragment', () => {
  assert.deepEqual(parseAuthenticationCallback('lockstep://auth/confirm?code=test-code'), { kind: 'confirm', code: 'test-code' })
  assert.deepEqual(parseAuthenticationCallback('lockstep://auth/recovery?code=test%2Dcode'), { kind: 'recovery', code: 'test-code' })
  assert.deepEqual(parseAuthenticationCallback('lockstep://auth/recovery#error=access_denied&error_code=otp_expired&error_description=Email+link+expired'), { kind: 'recovery', errorCode: 'otp_expired' })
  assert.deepEqual(parseAuthenticationCallback('lockstep://auth/recovery?error_code=otp_expired'), { kind: 'recovery', errorCode: 'otp_expired' })
  for (const url of [
    'lockstep://auth/recovery#access_token=not-accepted',
    'lockstep://auth/recovery?code=a&code=b',
    'lockstep://auth/recovery?code=%ZZ',
    'lockstep://auth/recovery#code=a'
  ]) {
    assert.deepEqual(parseAuthenticationCallback(url), { kind: 'recovery', errorCode: 'invalid_callback' })
  }
  for (const url of ['https://example.com/auth/recovery?code=a', 'lockstep://auth/recovery-evil?code=a', 'lockstep://other/recovery?code=a']) {
    assert.equal(parseAuthenticationCallback(url), null)
  }
})

test('recovery error messages are actionable and do not expose raw server errors', () => {
  assert.match(recoveryErrorMessage({ code: 'otp_expired' }, 'verify'), /expired/)
  assert.match(recoveryErrorMessage({ code: 'over_request_rate_limit' }, 'verify'), /Too many/)
  assert.doesNotMatch(recoveryErrorMessage({ message: 'private request detail' }, 'verify'), /private/)
  assert.match(authenticationCallbackError('recovery', 'otp_expired'), /already been used/)
})

test('installed Supabase SDK emits PASSWORD_RECOVERY after verifying the recovery code', async () => {
  const events = []
  // Stub the transport; this test never connects to a real Supabase project.
  const auth = new AuthClient({
    url: 'https://local-test.invalid/auth/v1',
    storageKey: 'lockstep-test-recovery',
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
    flowType: 'pkce',
    fetch: async (url, init) => {
      assert.equal(url, 'https://local-test.invalid/auth/v1/verify')
      const body = JSON.parse(init.body)
      assert.equal(body.type, 'recovery')
      assert.equal(body.email, 'test@example.com')
      assert.equal(body.token, '012345')
      return new Response(JSON.stringify({
        access_token: 'fake-test-access-token',
        refresh_token: 'fake-test-refresh-token',
        expires_in: 3600,
        token_type: 'bearer',
        user: { id: 'test-user', email: 'test@example.com' }
      }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }
  })
  const { data: { subscription } } = auth.onAuthStateChange((event, session) => events.push([event, session?.user?.id]))
  try {
    await auth.getSession()
    const data = await verifyPasswordRecovery(auth, 'test@example.com', '012345')
    assert.equal(data.session.user.id, 'test-user')
    assert.ok(events.some(([event, id]) => event === 'PASSWORD_RECOVERY' && id === 'test-user'))
    assert.ok(!events.some(([event]) => event === 'SIGNED_IN'))
  } finally {
    subscription.unsubscribe()
  }
})
