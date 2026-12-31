import express from 'express'
import cors from 'cors'
import { nanoid } from 'nanoid'
import { authenticate, HttpError, publicName } from './auth.js'
import { calendarDates, checkedToday, leaderboardWindow, validateHealthSync } from './stepDates.js'
import { rankLeaderboard } from './leaderboard.js'
import { privacyHtml, privacyText, supportText, communityGuidelinesText } from './privacy.js'
import { nameValidation, publicGroupName } from './nameModeration.js'

export function createApp(supabase, authClient = supabase, { privacyFormat = 'html' } = {}) {
  const app = express()
  app.disable('x-powered-by')

  app.use(cors())
  app.use(express.json({ limit: '32kb' }))

  const dateKey = (offsetDays = 0) => {
    const date = new Date()
    date.setDate(date.getDate() + offsetDays)
    return date.toLocaleDateString('en-CA')
  }

  const handleSupabaseError = (error, message = 'Database error') => {
    if (!error) return
    if (process.env.NODE_ENV !== 'test') console.error(message, { code: error.code || null })
    const err = new Error(message)
    err.status = 500
    err.cause = error
    throw err
  }

  const mapUser = (row) => row && ({
    id: row.id,
    name: publicName(row.name),
    dailyGoal: row.daily_goal,
    unlockPolicy: row.unlock_policy,
    graceUnlocksRemaining: row.grace_unlocks_remaining,
    manualOverridesRemaining: row.manual_overrides_remaining,
    createdAt: row.created_at
  })

  const mapStep = (row) => row && ({
    id: row.id,
    userId: row.user_id,
    date: row.date,
    steps: row.steps,
    source: row.source,
    updatedAt: row.updated_at ?? null
  })

  const mapApp = (row) => row && ({
    id: row.id,
    userId: row.user_id,
    name: row.name,
    groupId: row.group_id,
    enabled: row.enabled,
    unlockMode: row.unlock_mode,
    unlockCostMinutes: row.unlock_cost_minutes
  })

  const mapAppGroup = (row) => row && ({
    id: row.id,
    userId: row.user_id,
    name: row.name
  })

  const mapGroup = (row, actorId, includeInvite = false) => ({
    id: row.id,
    name: publicGroupName(row.name),
    ownerId: row.owner_id,
    goalSteps: row.goal_steps,
    mode: row.mode,
    createdAt: row.created_at,
    role: row.owner_id === actorId ? 'owner' : 'member',
    memberCount: Number(row.member_count),
    optOutOfUnlock: Boolean(row.opt_out_of_unlock),
    ...((includeInvite || row.owner_id === actorId) && row.invite_code ? { inviteCode: row.invite_code } : {})
  })

  const groupRPC = async (name, params, message) => {
    const { data, error } = await supabase.rpc(name, params)
    if (error) {
      // Only known business-rule codes from our functions are exposed. Raw
      // database errors (which may contain sensitive values) stay private.
      const known = {
        PT400: 'Enter a group name of 1–50 characters',
        PT403: name === 'lockstep_join_group' ? 'This group is unavailable to join' : 'You do not have permission to do that in this group',
        PT404: name === 'lockstep_join_group' ? 'Invalid group invitation' : 'Profile not found',
        PT409: error.message === 'This group is full (50 members)' ? 'This group is full (50 members)' : 'You can join up to 20 groups'
      }
      if (Object.hasOwn(known, error.code)) throw new HttpError(Number(error.code.slice(2)), known[error.code])
      if (error.code === 'PGRST202' || error.code === '42883') {
        throw new HttpError(503, 'Group database migration required. Please try again after the API is updated.')
      }
      handleSupabaseError(error, message)
    }
    return data
  }

  const moderationRPC = async (name, params) => {
    const { data, error } = await supabase.rpc(name, params)
    if (error) {
      const missing = ['PGRST202', '42883', '42P01'].includes(error.code)
      if (missing) throw new HttpError(503, 'Safety features are temporarily unavailable. Please try again later.')
      const known = {
        PT400: 'Invalid safety request',
        PT403: 'This group or member is unavailable',
        PT429: name === 'lockstep_block_member'
          ? 'Your block list is full. Manage blocked users in Profile.'
          : 'Report limit reached. Please try again later or contact support.'
      }
      if (Object.hasOwn(known, error.code)) throw new HttpError(Number(error.code.slice(2)), known[error.code])
      handleSupabaseError(error, 'Safety request failed')
    }
    return data
  }

  const safeId = (value) => typeof value === 'string' && value.length > 0 && value.length <= 128
    && /^[A-Za-z0-9_-]+$/.test(value)
  const reportReasons = new Set(['inappropriate_name', 'harassment', 'impersonation', 'spam', 'other'])

  const fetchUserById = async (userId) => {
    const { data, error } = await supabase
      .from('users')
      .select('*')
      .eq('id', userId)
      .maybeSingle()
    handleSupabaseError(error, 'Failed to load user')
    return mapUser(data)
  }

  // Only the verified Supabase subject can provision a profile. A conflict
  // can occur if a user opens two screens/devices at the same time.
  const ensureUser = async (authUser) => {
    const existing = await fetchUserById(authUser.id)
    if (existing) return existing

    const metadata = authUser.user_metadata || {}
    const name = publicName(metadata.full_name || metadata.name)
    const { error } = await supabase.from('users').upsert({
      id: authUser.id,
      name,
      daily_goal: 8000,
      unlock_policy: { stepsPerBlock: 2500, minutesPerBlock: 15, fullUnlockAtSteps: 8000 },
      grace_unlocks_remaining: 2,
      manual_overrides_remaining: 1
    }, { onConflict: 'id', ignoreDuplicates: true })
    handleSupabaseError(error, 'Failed to create user')
    const user = await fetchUserById(authUser.id)
    if (!user) throw new HttpError(500, 'Profile could not be loaded')
    return user
  }

  const checkAppGroup = async (groupId, userId) => {
    if (groupId === null || groupId === undefined) return
    const { data, error } = await supabase.from('app_groups')
      .select('id').eq('id', groupId).eq('user_id', userId).maybeSingle()
    handleSupabaseError(error, 'Failed to check app group')
    if (!data) throw new HttpError(404, 'App group not found')
  }

  const getStepsForDate = async (userId, date) => {
    const { data, error } = await supabase
      .from('steps')
      .select('*')
      .eq('user_id', userId)
      .eq('date', date)
      .maybeSingle()
    handleSupabaseError(error, 'Failed to load steps')
    return mapStep(data)
  }

  const computeStreaks = (entries, goal, today = dateKey()) => {
    const byDate = new Map(entries.map(entry => [entry.date, entry.steps]))
    const last30 = calendarDates(today, 30)
    let current = 0
    for (const date of last30) {
      const steps = byDate.get(date) ?? 0
      if (steps >= goal) {
        current += 1
      } else {
        break
      }
    }

    let best = 0
    let running = 0
    for (const date of last30.reverse()) {
      const steps = byDate.get(date) ?? 0
      if (steps >= goal) {
        running += 1
        best = Math.max(best, running)
      } else {
        running = 0
      }
    }

    return { current, best }
  }

  const computeUnlockStatus = (user, stepsToday) => {
    const policy = user.unlockPolicy || {
      stepsPerBlock: Math.max(1, Math.round(user.dailyGoal * 0.3)),
      minutesPerBlock: 15,
      fullUnlockAtSteps: user.dailyGoal
    }

    const blocks = Math.floor(stepsToday / policy.stepsPerBlock)
    const unlockMinutes = blocks * policy.minutesPerBlock
    const isFullUnlock = stepsToday >= policy.fullUnlockAtSteps
    const remainder = stepsToday % policy.stepsPerBlock
    const nextUnlockSteps = isFullUnlock ? 0 : Math.max(0, policy.stepsPerBlock - remainder)

    return {
      blocks,
      minutes: unlockMinutes,
      isFullUnlock,
      nextUnlockSteps,
      policy
    }
  }

  const computeAppUnlocks = (apps, unlockStatus) => {
    if (unlockStatus.isFullUnlock) {
      return { unlockedApps: apps.length, lockedApps: 0 }
    }

    let remainingMinutes = unlockStatus.minutes
    let unlocked = 0

    const incrementalApps = apps.filter(app => app.unlockMode === 'incremental')
    const fullApps = apps.filter(app => app.unlockMode === 'full')

    const sortedIncremental = [...incrementalApps].sort((a, b) => (a.unlockCostMinutes ?? 0) - (b.unlockCostMinutes ?? 0))

    for (const app of sortedIncremental) {
      const cost = app.unlockCostMinutes ?? 0
      if (remainingMinutes >= cost) {
        unlocked += 1
        remainingMinutes -= cost
      }
    }

    const lockedApps = apps.length - unlocked - fullApps.length
    return { unlockedApps: Math.max(0, unlocked), lockedApps: Math.max(0, lockedApps + fullApps.length) }
  }

  const buildDashboard = async (user, today) => {
    const entry = await getStepsForDate(user.id, today)
    const stepsToday = entry?.source === 'healthkit' ? entry.steps : 0

    const { data: appsData, error: appsError } = await supabase
      .from('apps')
      .select('*')
      .eq('user_id', user.id)
      .eq('enabled', true)
    handleSupabaseError(appsError, 'Failed to load apps')

    const apps = (appsData || []).map(mapApp)
    const unlockStatus = computeUnlockStatus(user, stepsToday)
    const { unlockedApps, lockedApps } = computeAppUnlocks(apps, unlockStatus)

    return {
      user,
      stepsToday,
      hasStepData: entry?.source === 'healthkit',
      dailyGoal: user.dailyGoal,
      progress: user.dailyGoal ? Math.min(1, stepsToday / user.dailyGoal) : 0,
      unlockStatus,
      appsLocked: lockedApps,
      appsUnlocked: unlockedApps,
      appsPreview: apps.slice(0, 4)
    }
  }

  app.get('/v1/health', (req, res) => {
    res.json({ ok: true, time: new Date().toISOString() })
  })

  app.get('/v1/privacy', (req, res) => {
    res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'")
    res.set('X-Content-Type-Options', 'nosniff')
    const email = process.env.LOCKSTEP_SUPPORT_EMAIL
    if (privacyFormat === 'text') return res.type('text/plain').send(privacyText(email))
    res.type('html').send(privacyHtml(email))
  })

  app.get('/v1/support', (_req, res) => {
    res.set('X-Content-Type-Options', 'nosniff')
    res.set('Content-Security-Policy', "default-src 'none'; base-uri 'none'; frame-ancestors 'none'")
    res.type('text/plain').send(supportText(process.env.LOCKSTEP_SUPPORT_EMAIL))
  })

  app.get('/v1/community-guidelines', (_req, res) => {
    res.set('X-Content-Type-Options', 'nosniff')
    res.set('Content-Security-Policy', "default-src 'none'; base-uri 'none'; frame-ancestors 'none'")
    res.type('text/plain').send(communityGuidelinesText(process.env.LOCKSTEP_SUPPORT_EMAIL))
  })

  // Every v1 data route below this line requires a verified identity.
  app.use('/v1', authenticate(authClient))

  // Keep the compatibility route while moving the client to /me.
  const getMe = async (req, res) => {
    try {
      res.json(await ensureUser(req.authUser))
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message })
    }
  }
  app.get('/v1/me', getMe)
  app.post('/v1/users/ensure', getMe)

  app.delete('/v1/me', async (req, res) => {
    try {
      if (req.body?.confirm !== 'DELETE') throw new HttpError(400, 'Confirm account deletion first')
      // Do not call Auth without the transactional cleanup migration in place.
      const { data: ready, error: checkError } = await supabase.rpc('lockstep_account_deletion_ready')
      if (checkError || ready !== true) throw new HttpError(503, 'Account deletion is temporarily unavailable. Please try again later.')
      const { error } = await supabase.auth.admin.deleteUser(req.authUser.id, false)
      if (error) {
        if (process.env.NODE_ENV !== 'test') console.error('Account deletion failed', { status: error.status, code: error.code })
        throw new HttpError(503, 'Could not delete your account. Please try again.')
      }
      res.json({ deleted: true })
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message })
    }
  })

  app.patch('/v1/me', async (req, res) => {
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
      const invalidName = nameValidation(name)
      if (invalidName) throw new HttpError(400, invalidName)
      await ensureUser(req.authUser)
      const { data, error } = await supabase.from('users').update({ name })
        .eq('id', req.authUser.id).select('*').single()
      handleSupabaseError(error, 'Failed to update profile')
      res.json(mapUser(data))
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message })
    }
  })

  app.get('/v1/users/:id', async (req, res) => {
    try {
      if (req.params.id !== req.authUser.id) throw new HttpError(403, 'Cannot access another user’s profile')
      const user = await ensureUser(req.authUser)
      const endDate = checkedToday(req.query.today)
      const startDate = calendarDates(endDate, 30).at(-1)
      const { data: entriesData, error: entriesError } = await supabase
        .from('steps')
        .select('*')
        .eq('user_id', user.id)
        .eq('source', 'healthkit')
        .gte('date', startDate)
        .lte('date', endDate)
      handleSupabaseError(entriesError, 'Failed to load steps')
      const entries = (entriesData || []).map(mapStep)
      const streaks = computeStreaks(entries, user.dailyGoal, endDate)
      res.json({ user, streaks })
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message })
    }
  })

  app.get('/v1/profile', async (req, res) => {
    try {
      const user = await ensureUser(req.authUser)
      const endDate = checkedToday(req.query.today)
      const startDate = calendarDates(endDate, 30).at(-1)

      const { data: entriesData, error: entriesError } = await supabase
        .from('steps')
        .select('*')
        .eq('user_id', user.id)
        .eq('source', 'healthkit')
        .gte('date', startDate)
        .lte('date', endDate)
      handleSupabaseError(entriesError, 'Failed to load steps')

      const entries = (entriesData || []).map(mapStep)
      const streaks = computeStreaks(entries, user.dailyGoal, endDate)

      // The existing seven-day response remains backward-compatible. The new
      // Progress tab can also show all 30 calendar days already queried above.
      const byDate = new Map(entries.map(entry => [entry.date, entry.steps]))
      const history30 = calendarDates(endDate, 30).map(date => ({
        date,
        steps: byDate.get(date) ?? null
      }))
      const last7 = history30.slice(0, 7)

      const { data: bestEntry, error: bestError } = await supabase
        .from('steps')
        .select('steps')
        .eq('user_id', user.id)
        .eq('source', 'healthkit')
        .order('steps', { ascending: false })
        .limit(1)
        .maybeSingle()
      handleSupabaseError(bestError, 'Failed to load personal records')

      res.json({
        user,
        streaks,
        history: last7,
        history30,
        personalRecords: {
          bestDay: bestEntry?.steps ?? null
        }
      })
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message })
    }
  })

  app.get('/v1/dashboard', async (req, res) => {
    try {
      const payload = await buildDashboard(await ensureUser(req.authUser), checkedToday(req.query.today))
      res.json(payload)
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message })
    }
  })

  app.get('/v1/steps/today', async (req, res) => {
    try {
      const user = await ensureUser(req.authUser)
      const today = checkedToday(req.query.today)
      const entry = await getStepsForDate(user.id, today)
      res.json({ userId: user.id, date: today, steps: entry?.source === 'healthkit' ? entry.steps : null })
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message })
    }
  })

  // Replace absolute daily totals atomically; never increment step deltas.
  // One locally opted-in device per account is assumed for MVP. Re-reading
  // a day can correct a lower total as well as increase it.
  app.post('/v1/steps/sync', async (req, res) => {
    try {
      const entries = validateHealthSync(req.body)
      const user = await ensureUser(req.authUser)
      const syncedAt = new Date().toISOString()
      const rows = entries.map(({ date, steps }) => ({
        id: `health_${user.id}_${date}`,
        user_id: user.id,
        date,
        steps,
        source: 'healthkit',
        updated_at: syncedAt
      }))
      const { error } = await supabase.from('steps').upsert(rows, { onConflict: 'user_id,date' })
      handleSupabaseError(error, 'Failed to synchronize steps')
      res.json({ syncedAt, count: rows.length })
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message })
    }
  })

  // Retire legacy increments: they are not Apple Health measurements and
  // repeated uploads could inflate a leaderboard.
  app.post('/v1/steps', (_req, res) => {
    res.status(410).json({ error: 'Use Apple Health daily step synchronization instead.' })
  })

  app.get('/v1/apps', async (req, res) => {
    try {
      const user = await ensureUser(req.authUser)
      const { data, error } = await supabase
        .from('apps')
        .select('*')
        .eq('user_id', user.id)
      handleSupabaseError(error, 'Failed to load apps')
      res.json((data || []).map(mapApp))
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message })
    }
  })

  app.post('/v1/apps', async (req, res) => {
    try {
      const { name, groupId, unlockMode, unlockCostMinutes, enabled } = req.body || {}
      const user = await ensureUser(req.authUser)
      if (!name) {
        res.status(400).json({ error: 'name is required' })
        return
      }
      await checkAppGroup(groupId, user.id)
      const appEntry = {
        id: `app_${nanoid(6)}`,
        user_id: user.id,
        name,
        group_id: groupId || null,
        enabled: enabled ?? true,
        unlock_mode: unlockMode || 'incremental',
        unlock_cost_minutes: Number(unlockCostMinutes) || 10
      }
      const { data, error } = await supabase
        .from('apps')
        .insert(appEntry)
        .select('*')
        .single()
      handleSupabaseError(error, 'Failed to create app')
      res.status(201).json(mapApp(data))
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message })
    }
  })

  app.patch('/v1/apps/:id', async (req, res) => {
    try {
      const { name, groupId, unlockMode, unlockCostMinutes, enabled } = req.body || {}
      await checkAppGroup(groupId, req.authUser.id)
      const updates = {}
      if (name !== undefined) updates.name = name
      if (groupId !== undefined) updates.group_id = groupId
      if (unlockMode !== undefined) updates.unlock_mode = unlockMode
      if (unlockCostMinutes !== undefined) updates.unlock_cost_minutes = Number(unlockCostMinutes)
      if (enabled !== undefined) updates.enabled = enabled

      const { data, error } = await supabase
        .from('apps')
        .update(updates)
        .eq('id', req.params.id)
        .eq('user_id', req.authUser.id)
        .select('*')
        .maybeSingle()
      handleSupabaseError(error, 'Failed to update app')
      if (!data) {
        res.status(404).json({ error: 'app not found' })
        return
      }
      res.json(mapApp(data))
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message })
    }
  })

  app.delete('/v1/apps/:id', async (req, res) => {
    try {
      const { data, error } = await supabase
        .from('apps')
        .delete()
        .eq('id', req.params.id)
        .eq('user_id', req.authUser.id)
        .select('*')
        .maybeSingle()
      handleSupabaseError(error, 'Failed to delete app')
      if (!data) {
        res.status(404).json({ error: 'app not found' })
        return
      }
      res.json(mapApp(data))
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message })
    }
  })

  app.get('/v1/app-groups', async (req, res) => {
    try {
      const user = await ensureUser(req.authUser)
      const { data, error } = await supabase
        .from('app_groups')
        .select('*')
        .eq('user_id', user.id)
      handleSupabaseError(error, 'Failed to load app groups')
      res.json((data || []).map(mapAppGroup))
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message })
    }
  })

  app.post('/v1/app-groups', async (req, res) => {
    try {
      const { name } = req.body || {}
      const user = await ensureUser(req.authUser)
      if (!name) {
        res.status(400).json({ error: 'name is required' })
        return
      }
      const group = { id: `ag_${nanoid(6)}`, user_id: user.id, name }
      const { data, error } = await supabase
        .from('app_groups')
        .insert(group)
        .select('*')
        .single()
      handleSupabaseError(error, 'Failed to create app group')
      res.status(201).json(mapAppGroup(data))
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message })
    }
  })

  app.get('/v1/groups', async (req, res) => {
    try {
      const user = await ensureUser(req.authUser)
      const rows = await groupRPC('lockstep_list_groups', { p_user_id: user.id }, 'Failed to load groups')
      res.json((rows || []).map(row => mapGroup(row, user.id)))
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message })
    }
  })

  app.get('/v1/groups/:id', async (req, res) => {
    try {
      const row = await groupRPC('lockstep_group_details', {
        p_user_id: req.authUser.id, p_group_id: req.params.id
      }, 'Failed to load group')
      if (!row) throw new HttpError(403, 'You are not a member of this group')
      res.json(mapGroup(row, req.authUser.id, true))
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message })
    }
  })

  app.patch('/v1/groups/:id', async (req, res) => {
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
      const invalidName = nameValidation(name, 'group')
      if (invalidName) throw new HttpError(400, invalidName)
      const result = await groupRPC('lockstep_rename_group', {
        p_user_id: req.authUser.id, p_group_id: req.params.id, p_name: name
      }, 'Failed to rename group')
      res.json(result)
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message })
    }
  })

  app.post('/v1/groups', async (req, res) => {
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
      const invalidName = nameValidation(name, 'group')
      if (invalidName) throw new HttpError(400, invalidName)
      const user = await ensureUser(req.authUser)
      const row = await groupRPC('lockstep_create_group', { p_user_id: user.id, p_name: name }, 'Failed to create group')
      res.status(201).json(mapGroup(row, user.id))
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message })
    }
  })

  const joinGroup = async (req, res) => {
    try {
      const raw = req.body?.inviteCode
      if (typeof raw !== 'string' || raw.length > 100 || !raw.trim()) {
        throw new HttpError(400, 'An invitation code is required')
      }
      const user = await ensureUser(req.authUser)
      const result = await groupRPC('lockstep_join_group', {
        p_user_id: user.id, p_invite_code: raw.trim().toLowerCase(), p_group_id: req.params.id || null
      }, 'Failed to join group')
      res.status(result.joined ? 201 : 200).json({ groupId: result.group_id, joined: result.joined })
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message })
    }
  }
  app.post('/v1/groups/join', joinGroup)
  app.post('/v1/groups/:id/join', joinGroup)

  app.post('/v1/groups/:id/leave', async (req, res) => {
    try {
      const result = await groupRPC('lockstep_leave_group', {
        p_user_id: req.authUser.id, p_group_id: req.params.id
      }, 'Failed to leave group')
      res.json({ left: result.left, groupDeleted: result.group_deleted, ownershipTransferred: result.ownership_transferred })
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message })
    }
  })

  app.post('/v1/groups/:id/invite/rotate', async (req, res) => {
    try {
      const result = await groupRPC('lockstep_rotate_invite', {
        p_user_id: req.authUser.id, p_group_id: req.params.id
      }, 'Failed to change invitation')
      res.json({ inviteCode: result.invite_code })
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message })
    }
  })

  // Actor identity is always verified by authenticate(); targets are scoped
  // to shared group membership inside the service-only database RPCs.
  app.post('/v1/moderation/reports', async (req, res) => {
    try {
      const { groupId, targetUserId = null, reason, details = '' } = req.body || {}
      if (!safeId(groupId) || (targetUserId !== null && (!safeId(targetUserId) || targetUserId === req.authUser.id))
        || !reportReasons.has(reason) || typeof details !== 'string' || details.length > 300) {
        throw new HttpError(400, 'Choose a valid report reason and target. Details must be 300 characters or fewer.')
      }
      const result = await moderationRPC('lockstep_report_content', {
        p_user_id: req.authUser.id, p_group_id: groupId, p_target_user_id: targetUserId,
        p_reason: reason, p_details: details.trim()
      })
      res.status(result.duplicate ? 200 : 201).json({ reported: true, duplicate: Boolean(result.duplicate) })
    } catch (error) { res.status(error.status || 500).json({ error: error.message }) }
  })
  app.get('/v1/moderation/blocks', async (req, res) => {
    try {
      const rows = await moderationRPC('lockstep_list_blocks', { p_user_id: req.authUser.id })
      res.json((rows || []).map(row => ({ userId: row.user_id, name: publicName(row.name), createdAt: row.created_at })))
    } catch (error) { res.status(error.status || 500).json({ error: error.message }) }
  })
  app.post('/v1/moderation/blocks', async (req, res) => {
    try {
      const { groupId, targetUserId } = req.body || {}
      if (!safeId(groupId) || !safeId(targetUserId) || targetUserId === req.authUser.id) {
        throw new HttpError(400, 'Choose another member to block.')
      }
      await moderationRPC('lockstep_block_member', {
        p_user_id: req.authUser.id, p_group_id: groupId, p_target_user_id: targetUserId
      })
      res.json({ blocked: true })
    } catch (error) { res.status(error.status || 500).json({ error: error.message }) }
  })
  app.delete('/v1/moderation/blocks/:id', async (req, res) => {
    try {
      if (!safeId(req.params.id) || req.params.id === req.authUser.id) throw new HttpError(400, 'Invalid member.')
      await moderationRPC('lockstep_unblock_member', { p_user_id: req.authUser.id, p_target_user_id: req.params.id })
      res.json({ blocked: false })
    } catch (error) { res.status(error.status || 500).json({ error: error.message }) }
  })

  app.get('/v1/leaderboard', async (req, res) => {
    try {
      const scope = req.query.scope ?? 'daily'
      const groupId = req.query.groupId
      if (!['daily', 'weekly'].includes(scope)) throw new HttpError(400, 'Invalid leaderboard scope')
      if (typeof groupId !== 'string' || !groupId) throw new HttpError(400, 'A groupId is required')
      const window = leaderboardWindow(checkedToday(req.query.today), scope)
      const { startDate, endDate } = window
      const rows = await groupRPC('lockstep_group_leaderboard', {
        p_user_id: req.authUser.id, p_group_id: groupId, p_start: startDate, p_end: endDate
      }, 'Failed to load leaderboard')
      if (rows === null) throw new HttpError(403, 'You are not a member of this group')
      const entries = rankLeaderboard(rows)
      res.json({ scope, groupId, ...window, entries, fetchedAt: new Date().toISOString() })
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message })
    }
  })

  app.post('/v1/grace-unlock', async (req, res) => {
    try {
      const user = await ensureUser(req.authUser)
      if (user.graceUnlocksRemaining <= 0) {
        res.status(400).json({ error: 'No grace unlocks remaining' })
        return
      }

      const newCount = user.graceUnlocksRemaining - 1
      const { data: updatedUser, error: updateError } = await supabase
        .from('users')
        .update({ grace_unlocks_remaining: newCount })
        .eq('id', user.id)
        .select('*')
        .single()
      handleSupabaseError(updateError, 'Failed to update user')

      const unlockEvent = {
        id: `unlock_${nanoid(6)}`,
        user_id: user.id,
        date: dateKey(),
        type: 'grace'
      }
      const { error: unlockError } = await supabase
        .from('unlock_events')
        .insert(unlockEvent)
      handleSupabaseError(unlockError, 'Failed to log unlock')

      res.status(201).json({ userId: updatedUser.id, graceUnlocksRemaining: updatedUser.grace_unlocks_remaining })
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message })
    }
  })

  app.use((error, req, res, next) => {
    res.status(error.status || 500).json({ error: error.status === 400 ? 'Invalid request body' : error.status === 413 ? 'Request too large' : 'Unexpected error' })
  })

  return app
}
