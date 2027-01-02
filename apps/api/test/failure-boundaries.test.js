import test from 'node:test'
import assert from 'node:assert/strict'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { createApp } from '../src/app.js'
import { checkedToday, parseDateKey, validateHealthSync, calendarDates } from '../src/stepDates.js'
import { publicName } from '../src/auth.js'
import { nameValidation, publicGroupName } from '../src/nameModeration.js'
import { rankLeaderboard } from '../src/leaderboard.js'

process.env.NODE_ENV = 'test'

// Fresh application and fake dependencies for each test, no network binding.
const call = (app, path, { method = 'GET', token, raw } = {}) => new Promise((resolve, reject) => {
  const socket = new Socket()
  const req = new IncomingMessage(socket)
  req.method = method
  req.url = '/v1' + path
  req.headers = { 'content-type': 'application/json' }
  if (token !== undefined) req.headers.authorization = token
  if (raw !== undefined) {
    const buffer = Buffer.from(raw)
    req.headers['content-length'] = String(buffer.length)
    req.push(buffer)
  }
  req.push(null)
  const res = new ServerResponse(req)
  const chunks = []
  res.write = (chunk, encoding) => { chunks.push(Buffer.from(chunk, encoding)); return true }
  res.end = (chunk, encoding) => {
    if (chunk) chunks.push(Buffer.from(chunk, typeof encoding === 'string' ? encoding : undefined))
    const text = Buffer.concat(chunks).toString()
    socket.destroy()
    resolve({ status: res.statusCode, text, headers: res.getHeaders() })
    return res
  }
  res.on('error', reject)
  app(req, res)
})
const authenticated = { auth: { getUser: async () => ({ data: { user: { id: 'alice' } }, error: null }) } }
const noDatabase = { from() { assert.fail('unexpected database access') }, rpc() { assert.fail('unexpected RPC') } }
const bearer = 'Bearer test-token'

test('malformed authorization never reaches Auth or the database', async () => {
  const app = createApp(noDatabase, { auth: { getUser() { assert.fail('unexpected Auth request') } } })
  for (const token of [undefined, '', 'Basic foo', 'Bearer', 'Bearer two tokens']) {
    const result = await call(app, '/me', { token })
    assert.equal(result.status, 401)
    assert.equal(result.headers['cache-control'], 'no-store')
  }
})

test('Auth transport exceptions and missing verified identities fail closed', async () => {
  for (const [getUser, status] of [
    [async () => { throw Error('private transport detail') }, 503],
    [async () => ({ data: { user: {} }, error: null }), 401],
    [async () => ({ data: null, error: { status: 503, message: 'private transport detail' } }), 503]
  ]) {
    const app = createApp(noDatabase, { auth: { getUser } })
    const result = await call(app, '/me', { token: bearer })
    assert.equal(result.status, status)
    assert.doesNotMatch(result.text, /private transport detail/)
  }
})

test('bad JSON and oversized bodies receive JSON errors without touching database', async () => {
  const app = createApp(noDatabase, authenticated)
  for (const [raw, status] of [['{', 400], [JSON.stringify({ padding: 'x'.repeat(33000) }), 413]]) {
    const result = await call(app, '/steps/sync', { method: 'POST', token: bearer, raw })
    assert.equal(result.status, status)
    assert.equal(typeof JSON.parse(result.text).error, 'string')
  }
})

test('database read failure returns a generic error rather than a provider payload', async () => {
  const app = createApp({
    from() {
      return {
        select() { return this }, eq() { return this },
        async maybeSingle() { return { data: null, error: { code: 'XX000', message: 'private database details' } } }
      }
    }
  }, authenticated)
  const result = await call(app, '/me', { token: bearer })
  assert.equal(result.status, 500)
  assert.doesNotMatch(result.text, /private database details/)
  assert.equal(result.headers['cache-control'], 'no-store')
})

test('calendar boundary rejects invalid dates and accepts only adjacent local calendar labels', () => {
  const now = new Date('2027-01-01T00:01:00Z')
  assert.equal(checkedToday(undefined, now), '2027-01-01')
  for (const day of ['2026-12-31', '2027-01-01', '2027-01-02']) assert.equal(checkedToday(day, now), day)
  for (const day of [null, '', '2026-12-30', '2027-01-03', '2026-02-29', '2027-01-01T00:00:00Z']) {
    assert.throws(() => checkedToday(day, now), { status: 400 })
  }
  assert.equal(parseDateKey('2026-02-31'), null)
  assert.deepEqual(calendarDates('2024-03-01', 3), ['2024-03-01', '2024-02-29', '2024-02-28'])
})

test('step validation rejects negative, fractional, infinite, string and overflowing totals', () => {
  const now = new Date('2027-01-01T12:00:00Z')
  const today = '2027-01-01'
  for (const steps of [-1, 0.5, NaN, Infinity, '10', 2147483648, null]) {
    assert.throws(() => validateHealthSync({ today, entries: [{ date: today, steps }] }, now), { status: 400 })
  }
  assert.deepEqual(validateHealthSync({ today, entries: [{ date: today, steps: 0, email: 'not recorded' }] }, now), [{ date: today, steps: 0 }])
  assert.throws(() => validateHealthSync({ today, entries: [null] }, now), { status: 400 })
  assert.throws(() => validateHealthSync({ today, entries: [] }, now), { status: 400 })
})

test('public names never expose invalid legacy names, emails or control characters', () => {
  for (const value of [undefined, null, 12, '', 'a@example.test', 'Bad\u0000name', 'x'.repeat(51)]) {
    assert.ok(nameValidation(value))
    assert.equal(publicName(value), 'Member')
    assert.equal(publicGroupName(value), 'Private group')
  }
  assert.equal(publicName('  Alice  '), 'Alice')
  assert.equal(publicGroupName('  Walking Club  '), 'Walking Club')
  assert.equal(nameValidation('José'), null)
})

test('ranking accepts empty groups and ranks zero ahead of unsynced members', () => {
  assert.deepEqual(rankLeaderboard([]), [])
  const rows = [
    { user_id: 'b', name: 'Bob', steps: null, days_synced: 0 },
    { user_id: 'a', name: 'Alice', steps: '0', days_synced: '1', role: 'owner' },
    { user_id: 'c', name: 'c@example.test', steps: '3', days_synced: '1' }
  ]
  const before = structuredClone(rows)
  const result = rankLeaderboard(rows)
  assert.deepEqual(result.map(e => [e.userId, e.steps, e.rank]), [['c', 3, 1], ['a', 0, 2], ['b', null, null]])
  assert.equal(result[0].name, 'Member')
  assert.deepEqual(rows, before)
})
