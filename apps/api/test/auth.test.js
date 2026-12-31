import { test } from 'node:test'
import assert from 'node:assert/strict'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { createApp } from '../src/app.js'
import { calendarDates, checkedToday, leaderboardWindow } from '../src/stepDates.js'
import { rankLeaderboard } from '../src/leaderboard.js'
import { isObjectionableName, nameValidation, publicGroupName } from '../src/nameModeration.js'
import { privacyHtml, supportText, communityGuidelinesText } from '../src/privacy.js'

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

const today = new Date().toISOString().slice(0, 10)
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
  unlock_events: [],
  user_blocks: [],
  moderation_reports: []
}
const authUsers = {
  'alice-token': { id: 'alice', email: 'alice@example.test' },
  'bob-token': { id: 'bob', email: 'bob@example.test' },
  'new-token': { id: 'new', email: 'new@example.test' },
  'named-token': { id: 'named', user_metadata: { full_name: 'New Friend' } }
}
// In-memory stand-in for the PostgreSQL RPCs; database transactions and
// permission grants are also covered by the rollback-only SQL smoke test.
let serial = 0
let deletionReady = false
let deletionFailure = false
const deletedAccounts = []
const rpc = async (name, params = {}) => {
  const { p_user_id: actor, p_group_id: groupId, p_invite_code: invite, p_start: start, p_end: end } = params
  const ok = data => ({ data, error: null })
  const fail = (code, message) => ({ data: null, error: { code, message } })
  const group = db.groups.find(row => row.id === groupId)
  const members = id => db.group_members.filter(row => row.group_id === id)
  const isMember = id => members(id).some(row => row.user_id === actor)
  const target = params.p_target_user_id
  const visible = (a, b) => !db.user_blocks.some(row =>
    (row.blocker_id === a && row.blocked_id === b) || (row.blocker_id === b && row.blocked_id === a))
  const groupCount = () => db.group_members.filter(row => row.user_id === actor).length
  const rowForActor = g => {
    const { invite_code, ...row } = g
    return { ...row, owner_id: visible(actor, g.owner_id) ? g.owner_id : null, role: g.owner_id === actor ? 'owner' : 'member', member_count: members(g.id).filter(m => visible(actor, m.user_id)).length,
      ...(g.owner_id === actor ? { invite_code } : {}) }
  }
  switch (name) {
    case 'lockstep_account_deletion_ready': return ok(deletionReady)
    case 'lockstep_list_groups': return ok(db.groups.filter(g => isMember(g.id)).map(rowForActor))
    case 'lockstep_group_details':
      return ok(group && isMember(groupId) ? { ...rowForActor(group), invite_code: group.invite_code } : null)
    case 'lockstep_rename_group':
      if (!group || group.owner_id !== actor || !isMember(groupId)) return fail('PT403', 'Only the group owner can rename the group')
      group.name = params.p_name
      return ok({ name: group.name })
    case 'lockstep_create_group': {
      assert.ok(db.users.some(row => row.id === actor))
      if (groupCount() >= 20) return fail('PT409', 'You can join up to 20 groups')
      const id = 'created-' + ++serial
      const g = { id, name: params.p_name, owner_id: actor, invite_code: 'generated-invite-' + serial }
      db.groups.push(g)
      db.group_members.push({ id: 'membership-' + ++serial, group_id: id, user_id: actor, role: 'owner' })
      return ok(rowForActor(g))
    }
    case 'lockstep_join_group': {
      const g = db.groups.find(row => row.invite_code === invite && (!groupId || row.id === groupId))
      if (!g) return fail('PT404', 'Invalid group invitation')
      if (isMember(g.id)) return ok({ group_id: g.id, joined: false })
      if (members(g.id).some(m => !visible(actor, m.user_id))) return fail('PT403', 'This group is unavailable to join')
      if (groupCount() >= 20) return fail('PT409', 'You can join up to 20 groups')
      if (members(g.id).length >= 50) return fail('PT409', 'This group is full (50 members)')
      db.group_members.push({ id: 'membership-' + ++serial, group_id: g.id, user_id: actor, role: 'member' })
      return ok({ group_id: g.id, joined: true })
    }
    case 'lockstep_rotate_invite': {
      if (group?.owner_id !== actor || !isMember(groupId)) return fail('PT403', 'Only the group owner can change the invitation')
      group.invite_code = 'rotated-' + ++serial
      return ok({ invite_code: group.invite_code })
    }
    case 'lockstep_leave_group': {
      if (!group || !isMember(groupId)) return fail('PT403', 'You are not a member of this group')
      const index = db.group_members.findIndex(row => row.group_id === groupId && row.user_id === actor)
      const successor = members(groupId).find(row => row.user_id !== actor)
      db.group_members.splice(index, 1)
      if (group.owner_id === actor) {
        if (!successor) {
          db.groups.splice(db.groups.indexOf(group), 1)
          return ok({ left: true, group_deleted: true, ownership_transferred: false })
        }
        group.owner_id = successor.user_id
        group.invite_code = 'transferred-' + ++serial
        successor.role = 'owner'
        return ok({ left: true, group_deleted: false, ownership_transferred: true })
      }
      return ok({ left: true, group_deleted: false, ownership_transferred: false })
    }
    case 'lockstep_group_leaderboard': {
      if (!isMember(groupId)) return ok(null)
      return ok(members(groupId).filter(member => visible(actor, member.user_id)).map(member => {
        const profile = db.users.find(row => row.id === member.user_id)
        const steps = db.steps.filter(row => row.user_id === member.user_id && row.source === 'healthkit' && row.date >= start && row.date <= end)
        return { user_id: member.user_id, name: profile.name, role: group.owner_id === member.user_id ? 'owner' : 'member',
          steps: steps.length ? steps.reduce((sum, row) => sum + row.steps, 0) : null, days_synced: steps.length }
      }))
    }
    case 'lockstep_list_blocks':
      return ok(db.user_blocks.filter(b => b.blocker_id === actor).map(b => ({
        user_id: b.blocked_id, name: db.users.find(u => u.id === b.blocked_id).name, created_at: b.created_at
      })))
    case 'lockstep_block_member':
      if (actor === target) return fail('PT400')
      if (db.user_blocks.some(b => b.blocker_id === actor && b.blocked_id === target)) return ok({ blocked: true })
      if (!isMember(groupId) || !members(groupId).some(m => m.user_id === target)) return fail('PT403')
      if (db.user_blocks.filter(b => b.blocker_id === actor).length >= 200) return fail('PT429')
      db.user_blocks.push({ blocker_id: actor, blocked_id: target, created_at: new Date().toISOString() })
      return ok({ blocked: true })
    case 'lockstep_unblock_member':
      db.user_blocks = db.user_blocks.filter(b => b.blocker_id !== actor || b.blocked_id !== target)
      return ok({ blocked: false })
    case 'lockstep_report_content':
      if (!isMember(groupId) || (target && !members(groupId).some(m => m.user_id === target))) return fail('PT403')
      if (target === actor) return fail('PT400')
      if (db.moderation_reports.some(r => r.reporter_id === actor && r.group_id === groupId && r.target_user_id === target && r.status === 'pending')) {
        return ok({ reported: true, duplicate: true })
      }
      if (db.moderation_reports.filter(r => r.reporter_id === actor).length >= 10) return fail('PT429')
      db.moderation_reports.push({ reporter_id: actor, group_id: groupId, target_user_id: target,
        reported_name: target ? db.users.find(u => u.id === target).name : group.name,
        reason: params.p_reason, details: params.p_details, status: 'pending' })
      return ok({ reported: true, duplicate: false })
    default: assert.fail('Unexpected RPC: ' + name)
  }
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
const app = createApp({ from: fake.from, rpc, auth: { admin: {
  async deleteUser(id, softDelete) {
    assert.equal(softDelete, false)
    if (deletionFailure) return { error: { status: 500 } }
    deletedAccounts.push(id)
    return { error: null }
  }
} } }, { auth: fake.auth })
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
  for (const path of ['/steps', '/steps/sync', '/groups', '/groups/join', '/groups/private-group/leave', '/groups/private-group/invite/rotate', '/users/ensure', '/grace-unlock', '/apps', '/app-groups']) {
    assert.equal((await call(path, { method: 'POST', body: {} })).status, 401, path)
  }
  assert.equal((await call('/apps/app-b', { method: 'DELETE' })).status, 401)
  assert.equal((await call('/me', { method: 'PATCH', body: { name: 'A' } })).status, 401)
  assert.equal((await call('/me', { method: 'DELETE', body: { confirm: 'DELETE' } })).status, 401)
  assert.equal((await call('/privacy')).status, 200)
  assert.equal((await call('/support')).status, 200)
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
  assert.equal((await call('/groups/private-group', bob)).status, 403)
  assert.deepEqual((await call('/groups', bob)).body, [])
  assert.equal((await call('/groups', alice)).body[0].inviteCode, 'secret-invite')
  const result = await call('/leaderboard?groupId=private-group', alice)
  assert.equal(result.status, 200)
  assert.deepEqual(result.body.entries, [{ userId: 'alice', name: 'Alice T.', role: 'owner', steps: 4200, daysSynced: 1, rank: 1 }])
})

test('a newly created group is assigned to the authenticated user and remains private', async () => {
  const result = await call('/groups', { ...alice, method: 'POST', body: { name: 'New Group' } })
  assert.equal(result.status, 201)
  assert.equal(result.body.ownerId, 'alice')
  assert.match(result.body.inviteCode, /^generated-invite-/)
  assert.equal(result.body.memberCount, 1)
  assert.equal(result.body.role, 'owner')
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
  const detail = await call('/groups/private-group', bob)
  assert.equal(detail.status, 200)
  assert.equal(detail.body.inviteCode, 'secret-invite')
  assert.equal(detail.body.role, 'member')
  assert.equal(detail.body.memberCount, 2)
  const board = await call('/leaderboard?scope=weekly&groupId=private-group', bob)
  assert.equal(board.status, 200)
  assert.deepEqual(board.body.entries, [
    { userId: 'bob', name: 'Member', role: 'member', steps: 7000, daysSynced: 1, rank: 1 },
    { userId: 'alice', name: 'Alice T.', role: 'owner', steps: 4200, daysSynced: 1, rank: 2 }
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
  assert.equal(body.history.length, 7)
  const month = calendarDates(today, 30)
  assert.equal(body.history30.length, 30)
  assert.deepEqual(body.history30.map(row => row.date), month)
  assert.deepEqual(body.history30.slice(0, 7), body.history)
  assert.equal(body.history30.find(row => row.date === days[2]).steps, null)
  assert.equal(body.history30.find(row => row.date === days[3]).steps, 0)
  // A prior synced day outside the original seven-day view is available to
  // the account that owns it, but never to another account.
  db.steps.push({ id: 'older-health', user_id: 'alice', date: month[20], source: 'healthkit', steps: 1234 })
  db.steps.push({ id: 'older-other', user_id: 'bob', date: month[21], source: 'healthkit', steps: 5555 })
  const extended = (await call('/profile?today=' + today, alice)).body
  assert.equal(extended.history30.find(row => row.date === month[20]).steps, 1234)
  assert.equal(extended.history30.find(row => row.date === month[21]).steps, null)
  const result = await call('/leaderboard?scope=weekly&groupId=private-group', alice)
  assert.equal(result.body.entries.find(row => row.userId === 'alice').steps, new Date(today + 'T00:00:00Z').getUTCDay() === 1 ? 4900 : 8233)
})

test('calendar labels support leap days, daylight saving and local timezone boundaries', () => {
  assert.deepEqual(calendarDates('2024-03-01', 3), ['2024-03-01', '2024-02-29', '2024-02-28'])
  assert.deepEqual(calendarDates('2026-03-09', 3), ['2026-03-09', '2026-03-08', '2026-03-07'])
  const now = new Date('2026-12-30T01:00:00Z')
  assert.equal(checkedToday('2026-12-29', now), '2026-12-29')
  assert.throws(() => checkedToday('2026-12-28', now), /Invalid local date/)
})


test('calendar weeks begin Monday and end Sunday even across years', () => {
  assert.deepEqual(leaderboardWindow('2026-12-30', 'weekly'), {
    startDate: '2026-12-28', endDate: '2026-12-30', periodEndDate: '2027-01-03', daysInRange: 3
  })
  assert.deepEqual(leaderboardWindow('2027-01-04', 'weekly'), {
    startDate: '2027-01-04', endDate: '2027-01-04', periodEndDate: '2027-01-10', daysInRange: 1
  })
  assert.deepEqual(leaderboardWindow('2027-01-03', 'weekly'), {
    startDate: '2026-12-28', endDate: '2027-01-03', periodEndDate: '2027-01-03', daysInRange: 7
  })
  assert.deepEqual(leaderboardWindow('2027-01-03', 'daily'), {
    startDate: '2027-01-03', endDate: '2027-01-03', periodEndDate: '2027-01-03', daysInRange: 1
  })
})

test('current members can share group details but only the owner can rename', async () => {
  const path = '/groups/private-group'
  const change = (actor, name) => call(path, { ...actor, method: 'PATCH', body: { name } })
  assert.equal((await call(path, { token: 'new-token' })).status, 403)
  assert.equal((await change(bob, 'Not allowed')).status, 403)
  for (const name of ['', 'x'.repeat(51), 'bad\u0000name']) assert.equal((await change(alice, name)).status, 400)
  assert.deepEqual((await change(alice, '  Walking Friends  ')).body, { name: 'Walking Friends' })
  assert.equal((await call(path, bob)).body.name, 'Walking Friends')
  assert.equal((await call('/groups', bob)).body.find(g => g.id === 'private-group').name, 'Walking Friends')
  assert.equal((await call(path, bob)).body.inviteCode, 'secret-invite')
})

test('group names validate, group mutations cannot impersonate another user', async () => {
  for (const name of ['', '  ', 'x'.repeat(51), 12, 'a\u0000b']) {
    assert.equal((await call('/groups', { ...alice, method: 'POST', body: { name } })).status, 400)
  }
  assert.equal((await call('/groups', { ...alice, method: 'POST', body: { name: 'Unsafe', userId: 'bob' } })).status, 403)
  assert.equal((await call('/groups/private-group/leave', { ...alice, method: 'POST', body: { userId: 'bob' } })).status, 403)
  const created = await call('/groups', { ...alice, method: 'POST', body: { name: '  Morning crew  ', ownerId: 'bob' } })
  assert.equal(created.status, 201)
  assert.equal(created.body.name, 'Morning crew')
  assert.equal(created.body.ownerId, 'alice')
})

test('leaderboard uses the requested calendar window, ranks ties and real zero, not missing data', async () => {
  const day = calendarDates(today, 2)[1]
  // Both recent date labels and group membership matter. A manual sample is
  // never added to the result, even for a valid member.
  const join = async token => call('/groups/join', { token, method: 'POST', body: { inviteCode: 'secret-invite' } })
  assert.equal((await join('new-token')).status, 201)
  assert.equal((await join('named-token')).status, 201)
  db.steps.push({ id: 'bob-yesterday', user_id: 'bob', date: day, steps: 3333, source: 'healthkit' })
  db.steps.push({ id: 'measured-zero', user_id: 'new', date: day, steps: 0, source: 'healthkit' })
  db.steps.push({ id: 'unranked-manual', user_id: 'named', date: day, steps: 100000, source: 'manual' })
  const daily = await call(`/leaderboard?groupId=private-group&scope=daily&today=${day}`, alice)
  assert.equal(daily.status, 200)
  assert.equal(daily.body.startDate, day)
  assert.equal(daily.body.endDate, day)
  assert.deepEqual(daily.body.entries.map(e => [e.userId, e.steps, e.daysSynced, e.rank]), [
    ['alice', 3333, 1, 1], ['bob', 3333, 1, 1], ['new', 0, 1, 3], ['named', null, 0, null]
  ])
  const elapsed = (new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7
  const monday = calendarDates(today, elapsed + 1).at(-1)
  // Records from last Sunday and a future calendar day must never count.
  db.steps.push({ id: 'last-week', user_id: 'bob', date: calendarDates(today, elapsed + 2).at(-1), steps: 100000, source: 'healthkit' })
  db.steps.push({ id: 'future-day', user_id: 'bob', date: new Date(Date.parse(today) + 86400000).toISOString().slice(0, 10), steps: 100000, source: 'healthkit' })
  const weekly = await call(`/leaderboard?groupId=private-group&scope=weekly&today=${today}`, alice)
  assert.equal(weekly.status, 200)
  assert.equal(weekly.body.startDate, monday)
  assert.equal(weekly.body.daysInRange, elapsed + 1)
  assert.equal(weekly.body.endDate, today)
  assert.equal(weekly.body.entries.find(e => e.userId === 'alice').steps, elapsed === 0 ? 4900 : 8233)
  assert.equal(weekly.body.entries.find(e => e.userId === 'bob').steps, elapsed === 0 ? 7000 : 10333)
  assert.equal(weekly.body.entries.find(e => e.userId === 'alice').daysSynced, 1 + Number(elapsed >= 1) + Number(elapsed >= 3))
  assert.equal(weekly.body.entries.find(e => e.userId === 'named').rank, null)
  assert.equal((await call('/leaderboard?groupId=private-group&today=1970-01-01', alice)).status, 400)
})

test('only owners can rotate invitations; expired invitations cannot join', async () => {
  const path = '/groups/private-group/invite/rotate'
  assert.equal((await call(path, { ...bob, method: 'POST' })).status, 403)
  const rotated = await call(path, { ...alice, method: 'POST' })
  assert.equal(rotated.status, 200)
  assert.notEqual(rotated.body.inviteCode, 'secret-invite')
  assert.equal((await call('/groups/private-group', bob)).body.inviteCode, rotated.body.inviteCode)
  assert.equal((await call('/groups/join', { ...bob, method: 'POST', body: { inviteCode: 'secret-invite' } })).status, 404)
  assert.equal((await call('/groups/join', { ...bob, method: 'POST', body: { inviteCode: rotated.body.inviteCode.toUpperCase() } })).status, 200)
  assert.equal((await call('/groups', bob)).body.find(g => g.id === 'private-group').inviteCode, undefined)
})

test('leaving immediately revokes access and never deletes personal steps', async () => {
  const before = db.steps.length
  const left = await call('/groups/private-group/leave', { token: 'named-token', method: 'POST' })
  assert.deepEqual(left.body, { left: true, groupDeleted: false, ownershipTransferred: false })
  assert.equal((await call('/leaderboard?groupId=private-group', { token: 'named-token' })).status, 403)
  assert.deepEqual((await call('/groups', { token: 'named-token' })).body, [])
  assert.equal((await call('/groups/private-group', { token: 'named-token' })).status, 403)
  assert.equal((await call('/groups/private-group/leave', { token: 'named-token', method: 'POST' })).status, 403)
  assert.equal(db.steps.length, before)
})

test('owner departure transfers ownership and rotates invite; final departure removes only the group', async () => {
  const prior = (await call('/groups', alice)).body.find(g => g.id === 'private-group').inviteCode
  const before = db.steps.length
  const left = await call('/groups/private-group/leave', { ...alice, method: 'POST' })
  assert.deepEqual(left.body, { left: true, groupDeleted: false, ownershipTransferred: true })
  const newOwner = (await call('/groups', bob)).body.find(g => g.id === 'private-group')
  assert.equal(newOwner.ownerId, 'bob')
  assert.equal(newOwner.role, 'owner')
  assert.notEqual(prior, newOwner.inviteCode)
  assert.equal((await call('/leaderboard?groupId=private-group', alice)).status, 403)
  assert.equal((await call('/groups/join', { ...alice, method: 'POST', body: { inviteCode: prior } })).status, 404)
  assert.equal((await call('/groups/private-group/leave', { token: 'new-token', method: 'POST' })).status, 200)
  assert.deepEqual((await call('/groups/private-group/leave', { ...bob, method: 'POST' })).body,
    { left: true, groupDeleted: true, ownershipTransferred: false })
  assert.equal(db.groups.some(g => g.id === 'private-group'), false)
  assert.equal(db.steps.length, before)
})

test('rank positions are deterministic for ties regardless of database row order', () => {
  const rows = [{ user_id: 'c', name: 'Member', steps: null, days_synced: 0 },
    { user_id: 'b', name: 'B', steps: '100', days_synced: 1 },
    { user_id: 'a', name: 'A', steps: '100', days_synced: 1 },
    { user_id: 'z', name: 'Z', steps: '0', days_synced: 1 }]
  for (const input of [rows, [...rows].reverse()]) {
    assert.deepEqual(rankLeaderboard(input).map(e => [e.userId, e.steps, e.rank]), [
      ['a', 100, 1], ['b', 100, 1], ['z', 0, 3], ['c', null, null]
    ])
  }
})

test('account deletion fails closed without migration, requires confirmation and uses verified identity', async () => {
  const remove = body => call('/me', { ...alice, method: 'DELETE', body })
  assert.equal((await remove({})).status, 400)
  assert.equal((await remove({ confirm: 'DELETE' })).status, 503)
  assert.deepEqual(deletedAccounts, [])
  deletionReady = true
  assert.equal((await remove({ confirm: 'DELETE', userId: 'bob' })).status, 403)
  deletionFailure = true
  assert.equal((await remove({ confirm: 'DELETE' })).status, 503)
  assert.deepEqual(deletedAccounts, [])
  deletionFailure = false
  assert.deepEqual((await remove({ confirm: 'DELETE' })).body, { deleted: true })
  assert.deepEqual(deletedAccounts, ['alice'])
})

test('privacy policy is public, describes HealthKit use and escapes untrusted contact configuration', () => {
  const policy = privacyHtml('support@example.test')
  assert.match(policy, /Lockstep Privacy Policy/)
  assert.match(policy, /mailto:support@example.test/)
  assert.match(policy, /Apple Health/)
  assert.match(policy, /Delete account/)
  assert.doesNotMatch(privacyHtml('<script>alert(1)</script>'), /<script>/)
})


test('public support page uses the approved email and contains safe help instructions', () => {
  const support = supportText('<script>invalid</script>')
  assert.match(support, /Lockstep Support/)
  assert.match(support, /lockstephelp@gmail\.com/)
  assert.match(support, /Forgot password/)
  assert.match(support, /Delete account/)
  assert.doesNotMatch(support, /<script>/)
  assert.match(supportText('support@example.test'), /support@example\.test/)
})


test('name moderation blocks clear offensive words and evasion without substring false positives', async () => {
  for (const name of ['FUCK', 'f.u.c.k', 'f u c k', 'sh1t', 'ＦＵＣＫ', 'kill yourself', 'f\u200buck']) {
    assert.equal(isObjectionableName(name), true, name)
    assert.ok(nameValidation(name))
    assert.ok(nameValidation(name, 'group'))
    assert.equal(publicGroupName(name), 'Private group')
    assert.equal((await call('/me', { ...alice, method: 'PATCH', body: { name } })).status, 400)
    assert.equal((await call('/groups', { ...alice, method: 'POST', body: { name } })).status, 400)
  }
  for (const name of ['Scunthorpe Walkers', 'Class of 2027', 'Kody Takada', 'Héloïse', '東京 walkers']) {
    assert.equal(nameValidation(name), null, name)
  }
  assert.ok(nameValidation('a@example.test', 'group'))
})

test('moderation reports and blocks enforce authenticated shared membership and private queue', async () => {
  const created = await call('/groups', { ...alice, method: 'POST', body: { name: 'Safety QA' } })
  const groupId = created.body.id
  const invite = created.body.inviteCode
  const shared = { groupId, targetUserId: 'bob' }
  const report = (body, auth = alice) => call('/moderation/reports', { ...auth, method: 'POST', body })
  const block = (body, auth = alice) => call('/moderation/blocks', { ...auth, method: 'POST', body })
  assert.equal((await report({ ...shared, reason: 'spam' }, {})).status, 401)
  assert.equal((await block(shared, {})).status, 401)
  assert.equal((await call('/moderation/blocks')).status, 401)
  assert.equal((await call('/moderation/blocks/bob', { method: 'DELETE' })).status, 401)
  assert.equal((await report({ ...shared, reason: 'spam' })).status, 403)
  assert.equal((await block(shared)).status, 403)
  assert.equal((await call('/groups/join', { ...bob, method: 'POST', body: { inviteCode: invite } })).status, 201)
  assert.equal((await report({ ...shared, targetUserId: 'alice', reason: 'spam' })).status, 400)
  assert.equal((await report({ ...shared, reason: 'invalid' })).status, 400)
  assert.equal((await report({ ...shared, reason: 'spam', details: 'x'.repeat(301) })).status, 400)
  assert.equal((await block({ ...shared, userId: 'bob' })).status, 403)
  assert.equal((await report({ ...shared, reason: 'spam', userId: 'bob' })).status, 403)
  assert.equal((await report({ ...shared, reason: 'harassment', details: 'Relevant concern', status: 'actioned' })).status, 201)
  assert.equal(db.moderation_reports.at(-1).status, 'pending')
  assert.equal((await report({ ...shared, reason: 'harassment' })).body.duplicate, true)
  assert.equal(db.moderation_reports.length, 1)
  assert.equal((await report({ groupId, reason: 'inappropriate_name' }, bob)).status, 201)
  assert.equal(db.moderation_reports.at(-1).target_user_id, null)
  assert.equal((await report({ ...shared, reason: 'spam' }, { token: 'new-token' })).status, 403)
  assert.equal((await call('/moderation/reports', alice)).status, 404)
  assert.equal((await block(shared)).status, 200)
  assert.equal((await block(shared)).status, 200)
  assert.equal(db.user_blocks.length, 1)
  assert.deepEqual((await call('/moderation/blocks', bob)).body, [])
  assert.deepEqual((await call('/moderation/blocks', alice)).body.map(b => b.userId), ['bob'])
  for (const [actor, token] of [['alice', alice], ['bob', bob]]) {
    const board = await call('/leaderboard?groupId=' + groupId, token)
    assert.deepEqual(board.body.entries.map(e => e.userId), [actor])
    const detail = await call('/groups/' + groupId, token)
    assert.equal(detail.body.memberCount, 1)
    if (actor === 'bob') assert.equal(detail.body.ownerId, null)
  }
  // Another shared group cannot be joined until both sides unblock.
  const other = await call('/groups', { ...bob, method: 'POST', body: { name: 'New QA group' } })
  assert.equal((await call('/groups/join', { ...alice, method: 'POST', body: { inviteCode: other.body.inviteCode } })).status, 403)
  // Unblocking by the other account is not permission to delete Alice's block.
  assert.equal((await call('/moderation/blocks/alice', { ...bob, method: 'DELETE' })).status, 200)
  assert.equal(db.user_blocks.length, 1)
  await block({ groupId, targetUserId: 'alice' }, bob)
  await call('/moderation/blocks/bob', { ...alice, method: 'DELETE' })
  assert.deepEqual((await call('/leaderboard?groupId=' + groupId, alice)).body.entries.map(e => e.userId), ['alice'])
  await call('/moderation/blocks/alice', { ...bob, method: 'DELETE' })
  assert.equal((await call('/leaderboard?groupId=' + groupId, alice)).body.entries.length, 2)
  assert.equal((await call('/groups/join', { ...alice, method: 'POST', body: { inviteCode: other.body.inviteCode } })).status, 201)
})

test('community guidelines are public and describe reporting and blocking', async () => {
  assert.equal((await call('/community-guidelines')).status, 200)
  const text = communityGuidelinesText('<invalid>')
  assert.match(text, /Report concerns/)
  assert.match(text, /Block another member/)
  assert.match(text, /lockstephelp@gmail.com/)
  assert.doesNotMatch(text, /<invalid>/)
})
