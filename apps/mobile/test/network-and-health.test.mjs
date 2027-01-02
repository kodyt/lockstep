import test, { beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

// Exercise the actual mobile service modules with only native/transport
// boundaries replaced. No Expo runtime, phone, live Auth, or network needed.
const apiUrl = new URL('../src/services/api.js', import.meta.url).href
const healthUrl = new URL('../src/services/healthkit.js', import.meta.url).href
const state = {
  auth: { getSession: async () => ({ data: { session: null }, error: null }) },
  platform: { OS: 'ios' },
  nativeModules: {}
}
globalThis.__lockstepTestDependencies = state
globalThis.__DEV__ = false
process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://lockstep-test.invalid'
process.env.EXPO_PUBLIC_API_BASE = 'https://lockstep-test.invalid/v1'
const stub = source => 'data:text/javascript,' + encodeURIComponent(source)
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === apiUrl && specifier === './supabase') {
      return { url: stub('export const supabase = {auth: globalThis.__lockstepTestDependencies.auth}'), shortCircuit: true }
    }
    if (context.parentURL === healthUrl && specifier === 'react-native') {
      return { url: stub('export const Platform = globalThis.__lockstepTestDependencies.platform; export const NativeModules = globalThis.__lockstepTestDependencies.nativeModules'), shortCircuit: true }
    }
    if (context.parentURL === healthUrl && specifier === './api') return { url: apiUrl, shortCircuit: true }
    return nextResolve(specifier, context)
  }
})
const api = await import(apiUrl)
const health = await import(healthUrl)
hook.deregister()

const originalFetch = globalThis.fetch
const session = { user: { id: 'alice' }, access_token: 'test-token-not-a-real-secret' }
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })
const expectError = (fn, status, message) => assert.rejects(fn, e => e instanceof api.ApiError && e.status === status && message.test(e.message))
let requests
beforeEach(() => {
  requests = []
  state.auth.getSession = async () => ({ data: { session }, error: null })
  state.platform.OS = 'ios'
  delete state.nativeModules.LockstepHealth
  delete state.nativeModules.LockstepControls
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options })
    return json({ ok: true })
  }
})
afterEach(() => { globalThis.fetch = originalFetch })

test('release URLs use HTTPS and protected calls attach only the authenticated identity', async () => {
  assert.equal(api.privacyPolicyUrl(), 'https://lockstep-test.invalid/v1/privacy')
  assert.equal(api.supportUrl(), 'https://lockstep-test.invalid/v1/support')
  assert.equal(api.communityGuidelinesUrl(), 'https://lockstep-test.invalid/v1/community-guidelines')
  assert.deepEqual(await api.ensureUserRecord(), { ok: true })
  assert.equal(requests[0].url, 'https://lockstep-test.invalid/v1/me')
  assert.equal(requests[0].options.headers.Authorization, 'Bearer ' + session.access_token)
  assert.equal(requests[0].options.headers['Content-Type'], 'application/json')
})

test('session restoration failure and sign-out never send a request', async () => {
  state.auth.getSession = async () => ({ data: {}, error: { message: 'private details' } })
  await expectError(() => api.getGroups('alice'), 401, /restore your session/)
  state.auth.getSession = async () => ({ data: { session: null }, error: null })
  await expectError(() => api.getGroups('alice'), 401, /sign in/)
  assert.equal(requests.length, 0)
})

test('account switch prevents pending group writes, reports, deletes, and uploads', async () => {
  const actions = [
    () => api.renameGroup('g', 'Friends', 'bob'),
    () => api.submitModerationReport({ groupId: 'g', reason: 'spam' }, 'bob'),
    () => api.blockMember('g', 'alice', 'bob'),
    () => api.deleteAccount('bob'),
    () => api.uploadDailySteps('bob', { today: '2026-12-31', entries: [] })
  ]
  for (const action of actions) await expectError(action, 403, /Account changed/)
  assert.equal(requests.length, 0)
})

test('API errors, non-JSON responses, and offline failures are handled without crashing', async () => {
  globalThis.fetch = async () => json({ error: 'Group unavailable' }, 403)
  await expectError(() => api.getGroups('alice'), 403, /Group unavailable/)
  globalThis.fetch = async () => new Response('upstream failure', { status: 502 })
  await expectError(() => api.getGroups('alice'), 502, /Request failed/)
  globalThis.fetch = async () => new Response('unexpected HTML')
  await expectError(() => api.getGroups('alice'), 502, /Invalid response/)
  globalThis.fetch = async () => { throw new Error('offline; private transport details') }
  await expectError(() => api.getGroups('alice'), 503, /Check your connection/)
})

test('timeout aborts a stalled request and provides a recoverable error', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let signal
  globalThis.fetch = async (_url, options) => {
    signal = options.signal
    return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }))
  }
  const pending = expectError(() => api.getGroups('alice'), 503, /Check your connection/)
  await Promise.resolve()
  assert.ok(signal)
  t.mock.timers.tick(15_000)
  await pending
  assert.equal(signal.aborted, true)
})

test('group and moderation requests encode IDs and use the correct methods and bodies', async () => {
  await api.createGroup('Friends', 'alice')
  await api.joinGroup('test-invite', 'alice')
  await api.getGroup('a/b', 'alice')
  await api.renameGroup('a/b', 'New group', 'alice')
  await api.leaveGroup('a/b', 'alice')
  await api.rotateGroupInvite('a/b', 'alice')
  await api.getLeaderboard('weekly', 'a/b', 'alice', '2026-12-31')
  await api.submitModerationReport({ groupId: 'a/b', reason: 'other' }, 'alice')
  await api.blockMember('a/b', 'bob', 'alice')
  await api.getBlockedUsers('alice')
  await api.unblockMember('u/b', 'alice')
  await api.deleteAccount('alice')
  const actual = requests.map(({ url, options }) => [
    url.replace('https://lockstep-test.invalid/v1', ''), options.method || 'GET',
    options.body ? JSON.parse(options.body) : null
  ])
  assert.deepEqual(actual, [
    ['/groups', 'POST', { name: 'Friends' }],
    ['/groups/join', 'POST', { inviteCode: 'test-invite' }],
    ['/groups/a%2Fb', 'GET', null],
    ['/groups/a%2Fb', 'PATCH', { name: 'New group' }],
    ['/groups/a%2Fb/leave', 'POST', null],
    ['/groups/a%2Fb/invite/rotate', 'POST', null],
    ['/leaderboard?scope=weekly&groupId=a%2Fb&today=2026-12-31', 'GET', null],
    ['/moderation/reports', 'POST', { groupId: 'a/b', reason: 'other' }],
    ['/moderation/blocks', 'POST', { groupId: 'a/b', targetUserId: 'bob' }],
    ['/moderation/blocks', 'GET', null],
    ['/moderation/blocks/u%2Fb', 'DELETE', null],
    ['/me', 'DELETE', { confirm: 'DELETE' }]
  ])
  assert.throws(() => api.getLeaderboard('weekly', null, 'alice'), /Select a group/)
})

test('profile and dashboard requests preserve local date keys', async () => {
  assert.equal(api.localDateKey(new Date(2027, 0, 1, 0, 0)), '2027-01-01')
  await api.updateProfile('Alice', 'alice')
  await api.getProfile('alice', '2027-01-01')
  await api.getDashboard()
  await api.getStepsToday()
  assert.deepEqual(JSON.parse(requests[0].options.body), { name: 'Alice' })
  assert.match(requests[1].url, /profile\?today=2027-01-01$/)
  assert.match(requests[2].url, /dashboard\?today=\d{4}-\d{2}-\d{2}$/)
  assert.match(requests[3].url, /steps\/today\?today=\d{4}-\d{2}-\d{2}$/)
})

test('missing native HealthKit bridge and unsupported platforms are recoverable errors', async () => {
  state.platform.OS = 'android'
  assert.throws(() => health.requestHealthAuthorization(), /iPhone only/)
  state.platform.OS = 'ios'
  assert.throws(() => health.getDailyStepTotals(), /Rebuild/)
  state.nativeModules.LockstepControls = { requestHealthAuthorization() {}, getDailyStepTotals() {} }
  assert.throws(() => health.getDailyStepTotals(), /Rebuild/) // legacy debug-only bridge must not be used in release
  assert.equal(requests.length, 0)
})

test('HealthKit denial, invalid snapshot, and account changes cannot upload steps', async () => {
  state.nativeModules.LockstepHealth = {
    requestHealthAuthorization: async () => { throw new Error('denied') },
    getDailyStepTotals: async () => null
  }
  await assert.rejects(() => health.requestHealthAuthorization(), /denied/)
  await assert.rejects(() => health.syncHealthSteps('alice'), /did not return/)
  state.nativeModules.LockstepHealth.getDailyStepTotals = async () => ({ today: '2027-01-01', entries: [{ date: '2027-01-01', steps: 90 }] })
  await assert.rejects(() => health.syncHealthSteps('alice', () => false), /Account changed/)
  assert.equal(requests.length, 0)
})

test('HealthKit distinguishes no data from measured zero and uploads only daily totals for the current account', async () => {
  state.nativeModules.LockstepHealth = {
    requestHealthAuthorization: async () => true,
    getDailyStepTotals: async () => ({ today: '2027-01-01', entries: [] })
  }
  assert.equal(await health.requestHealthAuthorization(), true)
  assert.deepEqual(await health.syncHealthSteps('alice'), { today: '2027-01-01', todaySteps: null, syncedAt: null, count: 0 })
  assert.equal(requests.length, 0)
  state.nativeModules.LockstepHealth.getDailyStepTotals = async () => ({ today: '2027-01-01', entries: [{ date: '2027-01-01', steps: 0 }] })
  assert.deepEqual(await health.syncHealthSteps('alice'), { ok: true, today: '2027-01-01', todaySteps: 0 })
  assert.equal(requests[0].options.method, 'POST')
  assert.deepEqual(JSON.parse(requests[0].options.body), { userId: 'alice', today: '2027-01-01', entries: [{ date: '2027-01-01', steps: 0 }] })
})
