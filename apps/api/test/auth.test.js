import { test } from 'node:test'
import assert from 'node:assert/strict'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { createApp } from '../src/app.js'
import { calendarDates, checkedToday } from '../src/stepDates.js'

// Exercise the real Express routes against a small in-memory Supabase double.
// No Supabase credentials, paid services, or remote DB are needed.
class Query {
  constructor(db, table) {
    this.rows = db[table]
    this.table = table
    assert.ok(this.rows, 'Unexpected DB table: ' + table)
    this.filters = []
    this.operation = 'read'
    this.columns = '*'
  }
  select(columns = '*') { this.columns = columns; return this }
  eq(key, value) { this.filters.push(row => row[key] === value); return this }
  in(key, values) { this.filters.push(row => values.includes(row[key])); return this }
  gte(key, value) { this.filters.push(row => row[key] >= value); return this }
  lte(key, value) { this.filters.push(row => row[key] <= value); return this }
  order() { return this }
  limit(n) { this.max = n; return this }
  insert(row) { this.operation = 'insert'; this.record = row; return this }
  upsert(row, options) { this.operation = 'upsert'; this.record = row; this.options = options; return this }
  update(row) { this.operation = 'update'; this.record = row; return this }
  delete() { this.operation = 'delete'; return this }

  run(single = false) {
    let rows = this.rows.filter(row => this.filters.every(filter => filter(row)))
    if (this.operation === 'insert' || this.operation === 'upsert') {
      rows = (Array.isArray(this.record) ? this.record : [this.record]).map(item => {
        const record = { ...item }
        if (this.table === 'groups') record.invite_code ||= 'generated-invite'
        const keys = this.options?.onConflict?.split(',') || ['id']
        const existing = this.rows.find(row => keys.every(key => row[key] === record[key]))
        if (existing && this.operation === 'upsert') {
          if (!this.options.ignoreDuplicates) Object.assign(existing, record)
          return existing
        }
        this.rows.push(record)
        return record
      })
    } else if (this.operation === 'update') {
      rows.forEach(row => Object.assign(row, this.record))
    } else if (this.operation === 'delete') {
      for (const row of rows) this.rows.splice(this.rows.indexOf(row), 1)
    }
    if (this.max) rows = rows.slice(0, this.max)
    const selected = rows.map(row => this.columns === '*' ? { ...row } :
      Object.fromEntries(this.columns.split(',').map(key => [key, row[key]])))
    return { data: single ? selected[0] || null : selected, error: null }
  }
  maybeSingle() { return Promise.resolve(this.run(true)) }
  single() { return Promise.resolve(this.run(true)) }
  then(resolve, reject) { return Promise.resolve(this.run()).then(resolve, reject) }
}

const today = new Date().toLocaleDateString('en-CA')
const db = {
  users: [
    { id: 'alice', name: 'Alice', daily_goal: 8000 },
    { id: 'bob', name: 'bob@example.test', daily_goal: 8000 }
  ],
  groups: [{ id: 'private-group', name: 'Friends', owner_id: 'alice', invite_code: 'secret-invite' }],
  group_members: [{ id: 'member-a', group_id: 'private-group', user_id: 'alice', role: 'owner' }],
  steps: [
    { id: 'step-a', user_id: 'alice', date: today, steps: 4200, source: 'healthkit' },
    { id: 'step-b', user_id: 'bob', date: today, steps: 7000, source: 'healthkit' }
  ],
  apps: [{ id: 'app-b', user_id: 'bob', name: 'Bob’s app', enabled: true }],
  app_groups: [{ id: 'app-group-b', user_id: 'bob', name: 'Bob’s group' }],
  unlock_events: []
}
const authUsers = {
  'alice-token': { id: 'alice', email: 'alice@example.test' },
  'bob-token': { id: 'bob', email: 'bob@example.test' },
  'new-token': { id: 'new', email: 'new@example.test' },
  'named-token': { id: 'named', user_metadata: { full_name: 'New Friend' } }
}
const fake = {
  from(table) { return new Query(db, table) },
  auth: {
    async getUser(token) {
      if (token === 'offline') return { data: null, error: { status: 503 } }
      if (!authUsers[token]) return { data: null, error: { status: 401 } }
      return { data: { user: authUsers[token] }, error: null }
    }
  }
}

// The privileged database client deliberately has no auth method: this
// proves authenticated routes call the separately injected verifier.
const app = createApp({ from: fake.from }, { auth: fake.auth })
// In-process request/response streams exercise Express middleware and routes
// without binding a TCP port (also works in restricted CI sandboxes).
const call = (path, { token, method = 'GET', body } = {}) => new Promise((resolve, reject) => {
  const socket = new Socket()
  const req = new IncomingMessage(socket)
  req.method = method
  req.url = '/v1' + path
  req.headers = { 'content-type': 'application/json' }
  if (token) req.headers.authorization = 'Bearer ' + token
  if (body !== undefined) {
    const payload = Buffer.from(JSON.stringify(body))
    req.headers['content-length'] = String(payload.length)
    req.push(payload)
  }
  req.push(null)
  const res = new ServerResponse(req)
  const chunks = []
  res.write = (chunk, encoding) => { chunks.push(Buffer.from(chunk, encoding)); return true }
  res.end = (chunk, encoding) => {
    if (chunk) chunks.push(Buffer.from(chunk, typeof encoding === 'string' ? encoding : undefined))
    const raw = Buffer.concat(chunks).toString()
    let parsed = null
    try { parsed = JSON.parse(raw) } catch {}
    socket.destroy()
    resolve({ status: res.statusCode, body: parsed })
    return res
  }
  res.on('error', reject)
  app(req, res)
})
const alice = { token: 'alice-token' }
const bob = { token: 'bob-token' }

test('health is public; every data route rejects unauthenticated requests', async () => {
  assert.equal((await call('/health')).status, 200)
  for (const path of ['/me', '/profile', '/dashboard', '/groups', '/leaderboard?groupId=private-group', '/users/alice', '/users', '/apps', '/app-groups', '/steps/today']) {
    assert.equal((await call(path)).status, 401, path)
  }
  for (const path of ['/steps', '/steps/sync', '/groups', '/groups/join', '/users/ensure', '/grace-unlock', '/apps', '/app-groups']) {
    assert.equal((await call(path, { method: 'POST', body: {} })).status, 401, path)
  }
  assert.equal((await call('/apps/app-b', { method: 'DELETE' })).status, 401)
  assert.equal((await call('/me', { method: 'PATCH', body: { name: 'A' } })).status, 401)
})

test('invalid tokens are rejected and auth outages are distinguishable', async () => {
  assert.equal((await call('/me', { token: 'invalid' })).status, 401)
  assert.equal((await call('/me', { token: 'offline' })).status, 503)
})

test('client identity cannot override verified identity', async () => {
  assert.equal((await call('/profile?userId=bob', alice)).status, 403)
  assert.equal((await call('/users/bob', alice)).status, 403)
  assert.equal((await call('/users/ensure', { ...alice, method: 'POST', body: { authUserId: 'bob' } })).status, 403)
  assert.equal((await call('/steps', { ...alice, method: 'POST', body: { userId: 'bob', steps: 1000 } })).status, 403)
  assert.equal(db.steps.find(row => row.user_id === 'bob').steps, 7000)
  assert.equal((await call('/users', alice)).status, 404)
})

test('profile provisioning is based on verified identity, safe name, and is idempotent', async () => {
  for (let i = 0; i < 2; i++) {
    const me = await call('/me', { token: 'new-token' })
    assert.equal(me.status, 200)
    assert.equal(me.body.id, 'new')
    assert.equal(me.body.name, 'Member')
  }
  assert.equal(db.users.filter(row => row.id === 'new').length, 1)
  const named = await call('/me', { token: 'named-token' })
  assert.equal(named.body.name, 'New Friend')
})

test('own name can be updated, emails and empty names cannot', async () => {
  for (const name of ['', 'a@example.test', 'x'.repeat(51)]) {
    assert.equal((await call('/me', { ...alice, method: 'PATCH', body: { name } })).status, 400)
  }
  const result = await call('/me', { ...alice, method: 'PATCH', body: { name: ' Alice T. ' } })
  assert.equal(result.status, 200)
  assert.equal(result.body.name, 'Alice T.')
  assert.equal((await call('/me', bob)).body.name, 'Member')
})

test('app updates and deletes are scoped to their owner, not just app id', async () => {
  assert.equal((await call('/apps/app-b', { ...alice, method: 'PATCH', body: { name: 'Stolen' } })).status, 404)
  assert.equal((await call('/apps/app-b', { ...alice, method: 'DELETE' })).status, 404)
  assert.equal((await call('/apps', { ...alice, method: 'POST', body: { name: 'Other', groupId: 'app-group-b' } })).status, 404)
  assert.equal(db.apps[0].name, 'Bob’s app')
})

test('group lists, leaderboards and invitation codes are private', async () => {
  assert.equal((await call('/leaderboard', alice)).status, 400)
  assert.equal((await call('/leaderboard?scope=invalid&groupId=private-group', alice)).status, 400)
  assert.equal((await call('/leaderboard?groupId=private-group', bob)).status, 403)
  assert.deepEqual((await call('/groups', bob)).body, [])
  assert.equal((await call('/groups', alice)).body[0].inviteCode, 'secret-invite')
  const result = await call('/leaderboard?groupId=private-group', alice)
  assert.equal(result.status, 200)
  assert.deepEqual(result.body.entries, [{ userId: 'alice', name: 'Alice T.', steps: 4200 }])
})

test('a newly created group is assigned to the authenticated user and remains private', async () => {
  const result = await call('/groups', { ...alice, method: 'POST', body: { name: 'New Group' } })
  assert.equal(result.status, 201)
  assert.equal(result.body.ownerId, 'alice')
  assert.equal(result.body.inviteCode, 'generated-invite')
  assert.ok(db.group_members.some(row => row.group_id === result.body.id && row.user_id === 'alice' && row.role === 'owner'))
  assert.equal((await call('/leaderboard?groupId=' + result.body.id, bob)).status, 403)
})

test('joining requires valid secret rather than a known group id', async () => {
  assert.equal((await call('/groups/private-group/join', { ...bob, method: 'POST', body: {} })).status, 400)
  assert.equal((await call('/groups/join', { ...bob, method: 'POST', body: { inviteCode: 'wrong' } })).status, 404)
  assert.equal((await call('/groups/join', { ...bob, method: 'POST', body: { inviteCode: 'secret-invite' } })).status, 201)
  assert.equal((await call('/groups/join', { ...bob, method: 'POST', body: { inviteCode: 'secret-invite' } })).status, 200)
  assert.equal(db.group_members.filter(row => row.user_id === 'bob').length, 1)
  const group = (await call('/groups', bob)).body[0]
  assert.equal(group.id, 'private-group')
  assert.equal(group.inviteCode, undefined)
  const board = await call('/leaderboard?scope=weekly&groupId=private-group', bob)
  assert.equal(board.status, 200)
  assert.deepEqual(board.body.entries, [
    { userId: 'bob', name: 'Member', steps: 7000 },
    { userId: 'alice', name: 'Alice T.', steps: 4200 }
  ])
})


test('HealthKit sync replaces daily totals idempotently and accepts corrections', async () => {
  const yesterday = calendarDates(today, 2)[1]
  const send = (entries, extra = {}) => call('/steps/sync', { ...alice, method: 'POST', body: { today, entries, ...extra } })
  const entries = [{ date: today, steps: 5200 }, { date: yesterday, steps: 3333 }]
  for (let i = 0; i < 2; i++) assert.equal((await send(entries)).status, 200)
  assert.equal(db.steps.filter(row => row.user_id === 'alice' && row.date === today).length, 1)
  assert.equal((await call('/steps/today?today=' + today, alice)).body.steps, 5200)
  assert.equal((await send([{ date: today, steps: 4900 }])).status, 200)
  assert.equal((await call('/steps/today?today=' + today, alice)).body.steps, 4900)
  assert.equal(db.steps.find(row => row.user_id === 'alice' && row.date === yesterday).steps, 3333)
  assert.equal(db.steps.find(row => row.user_id === 'bob').steps, 7000)
  assert.equal((await send(entries, { userId: 'bob' })).status, 403)
  assert.equal((await call('/steps', { ...alice, method: 'POST', body: { steps: 99 } })).status, 410)
})

test('HealthKit sync rejects empty, malformed, duplicate and out-of-window totals', async () => {
  for (const entries of [[], [{ date: '2026-02-30', steps: 1 }], [{ date: today, steps: -1 }],
    [{ date: today, steps: 1.5 }], [{ date: today, steps: '100' }],
    [{ date: calendarDates(today, 8)[7], steps: 1 }], [{ date: today, steps: 1 }, { date: today, steps: 2 }]]) {
    assert.equal((await call('/steps/sync', { ...alice, method: 'POST', body: { today, entries } })).status, 400)
  }
  assert.equal((await call('/steps/sync', { ...alice, method: 'POST', body: { today: '1970-01-01', entries: [{ date: today, steps: 1 }] } })).status, 400)
  assert.equal((await call('/steps/today?today=' + today, alice)).body.steps, 4900)
})

test('history distinguishes missing HealthKit data from measured zero and excludes old manual entries', async () => {
  const days = calendarDates(today, 7)
  db.steps.push({ id: 'legacy', user_id: 'alice', date: days[2], steps: 12345, source: 'manual' })
  assert.equal((await call('/steps/sync', { ...alice, method: 'POST', body: { today, entries: [{ date: days[3], steps: 0 }] } })).status, 200)
  const { body, status } = await call('/profile?today=' + today, alice)
  assert.equal(status, 200)
  assert.equal(body.history.find(row => row.date === days[2]).steps, null)
  assert.equal(body.history.find(row => row.date === days[3]).steps, 0)
  const result = await call('/leaderboard?scope=weekly&groupId=private-group', alice)
  assert.equal(result.body.entries.find(row => row.userId === 'alice').steps, 8233)
})

test('calendar labels support leap days, daylight saving and local timezone boundaries', () => {
  assert.deepEqual(calendarDates('2024-03-01', 3), ['2024-03-01', '2024-02-29', '2024-02-28'])
  assert.deepEqual(calendarDates('2026-03-09', 3), ['2026-03-09', '2026-03-08', '2026-03-07'])
  const now = new Date('2026-12-30T01:00:00Z')
  assert.equal(checkedToday('2026-12-29', now), '2026-12-29')
  assert.throws(() => checkedToday('2026-12-28', now), /Invalid local date/)
})
