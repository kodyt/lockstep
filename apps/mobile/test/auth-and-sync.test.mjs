import test from 'node:test'
import assert from 'node:assert/strict'
import { isValidEmail, validateName, validatePassword } from '../src/services/authValidation.js'
import { HEALTH_SYNC_INTERVAL_MS, HEALTH_SYNC_MIN_GAP_MS, LEADERBOARD_REFRESH_INTERVAL_MS, shouldAutoSync } from '../src/services/healthSyncSchedule.js'

test('auth validation accepts ordinary credentials and preserves password policy', () => {
  assert.equal(isValidEmail(' tester@example.com '), true)
  for (const email of ['example.com', 'a b@example.com', 'a@@example.com', 'a@example']) {
    assert.equal(isValidEmail(email), false)
  }
  assert.equal(validatePassword('sample1'), null)
  assert.ok(validatePassword('abc1'))
  assert.ok(validatePassword('abcdef'))
  assert.ok(validatePassword('123456'))
  assert.equal(validateName(' Kody '), null)
  assert.ok(validateName(''))
  assert.ok(validateName('hello@example.com'))
  assert.ok(validateName('x'.repeat(51)))
})

test('automatic sync requires explicit consent and an active app', () => {
  const now = 120_000
  const base = { connected: true, appState: 'active', lastAttemptAt: null, now }
  assert.equal(shouldAutoSync(base), true)
  for (const connected of [false, null]) assert.equal(shouldAutoSync({ ...base, connected }), false)
  for (const appState of ['background', 'inactive', null]) assert.equal(shouldAutoSync({ ...base, appState }), false)
})

test('automatic sync throttles revisits while allowing foreground updates', () => {
  const base = { connected: true, appState: 'active', lastAttemptAt: 100_000 }
  assert.equal(shouldAutoSync({ ...base, now: 100_001 }), false)
  assert.equal(shouldAutoSync({ ...base, now: 100_000 + HEALTH_SYNC_MIN_GAP_MS - 1 }), false)
  assert.equal(shouldAutoSync({ ...base, now: 100_000 + HEALTH_SYNC_MIN_GAP_MS }), true)
  assert.equal(shouldAutoSync({ ...base, now: 100_000 + HEALTH_SYNC_INTERVAL_MS }), true)
  assert.equal(shouldAutoSync({ ...base, now: 99_000 }), true) // Device clock moved backwards.
  assert.equal(HEALTH_SYNC_INTERVAL_MS, 600_000)
  assert.equal(LEADERBOARD_REFRESH_INTERVAL_MS, 60_000)
})
