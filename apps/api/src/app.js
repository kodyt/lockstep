import express from 'express'
import cors from 'cors'
import { nanoid } from 'nanoid'
import { authenticate, HttpError, isDisplayName, publicName } from './auth.js'
import { calendarDates, checkedToday, validateHealthSync } from './stepDates.js'

export function createApp(supabase, authClient = supabase) {
  const app = express()
  app.disable('x-powered-by')

  app.use(cors())
  app.use(express.json({ limit: '32kb' }))

  const dateKey = (offsetDays = 0) => {
    const date = new Date()
    date.setDate(date.getDate() + offsetDays)
    return date.toLocaleDateString('en-CA')
  }

  const lastNDates = (days) => Array.from({ length: days }).map((_, index) => dateKey(-index))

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

  const mapGroup = (row) => row && ({
    id: row.id,
    name: row.name,
    ownerId: row.owner_id,
    goalSteps: row.goal_steps,
    mode: row.mode,
    createdAt: row.created_at
  })

  const mapGroupMember = (row) => row && ({
    id: row.id,
    groupId: row.group_id,
    userId: row.user_id,
    role: row.role,
    optOutOfUnlock: row.opt_out_of_unlock
  })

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

  const requireMembership = async (groupId, userId) => {
    const { data, error } = await supabase.from('group_members')
      .select('id').eq('group_id', groupId).eq('user_id', userId).maybeSingle()
    handleSupabaseError(error, 'Failed to verify group membership')
    if (!data) throw new HttpError(403, 'You are not a member of this group')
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

  // Every v1 route below this line requires a verified identity.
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

  app.patch('/v1/me', async (req, res) => {
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
      if (!isDisplayName(name)) throw new HttpError(400, 'Enter a display name of 1–50 characters, not an email address')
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

      const last7 = calendarDates(endDate, 7).map(date => ({
        date,
        steps: entries.find(entry => entry.date === date)?.steps ?? null
      }))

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
      const { data: memberData, error: memberError } = await supabase
        .from('group_members')
        .select('*')
        .eq('user_id', user.id)
      handleSupabaseError(memberError, 'Failed to load group memberships')

      const memberships = (memberData || []).map(mapGroupMember)
      if (!memberships.length) {
        res.json([])
        return
      }

      const groupIds = memberships.map(member => member.groupId)
      const { data: groupData, error: groupError } = await supabase
        .from('groups')
        .select('*')
        .in('id', groupIds)
      handleSupabaseError(groupError, 'Failed to load groups')

      const groups = (groupData || []).map(mapGroup)
      const response = memberships.map(member => {
        const group = groups.find(entry => entry.id === member.groupId)
        const row = (groupData || []).find(entry => entry.id === member.groupId)
        return group ? {
          ...group, role: member.role, optOutOfUnlock: member.optOutOfUnlock,
          ...(group.ownerId === user.id ? { inviteCode: row.invite_code } : {})
        } : null
      }).filter(Boolean)

      res.json(response)
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message })
    }
  })

  app.post('/v1/groups', async (req, res) => {
    try {
      const { name, goalSteps, mode } = req.body || {}
      const user = await ensureUser(req.authUser)
      if (!name) {
        res.status(400).json({ error: 'name is required' })
        return
      }
      const group = {
        id: `grp_${nanoid(6)}`,
        name,
        owner_id: user.id,
        goal_steps: Number(goalSteps) || 20000,
        mode: mode || 'shared'
      }
      const { data: groupData, error: groupError } = await supabase
        .from('groups')
        .insert(group)
        .select('*')
        .single()
      handleSupabaseError(groupError, 'Failed to create group')

      const membership = {
        id: `gm_${nanoid(6)}`,
        group_id: group.id,
        user_id: user.id,
        role: 'owner',
        opt_out_of_unlock: false
      }
      const { error: memberError } = await supabase
        .from('group_members')
        .insert(membership)
      handleSupabaseError(memberError, 'Failed to create group membership')

      res.status(201).json({ ...mapGroup(groupData), inviteCode: groupData.invite_code })
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message })
    }
  })

  const joinGroup = async (req, res) => {
    try {
      const user = await ensureUser(req.authUser)
      const inviteCode = req.body?.inviteCode
      if (typeof inviteCode !== 'string' || inviteCode.length > 100 || !inviteCode.trim()) {
        throw new HttpError(400, 'An invitation code is required')
      }
      let query = supabase.from('groups').select('id').eq('invite_code', inviteCode.trim())
      if (req.params.id) query = query.eq('id', req.params.id)
      const { data: groupData, error: groupError } = await query.maybeSingle()
      handleSupabaseError(groupError, 'Failed to load group')
      if (!groupData) {
        res.status(404).json({ error: 'Invalid group invitation' })
        return
      }

      const { data: existing, error: existingError } = await supabase
        .from('group_members')
        .select('*')
        .eq('group_id', groupData.id)
        .eq('user_id', user.id)
        .maybeSingle()
      handleSupabaseError(existingError, 'Failed to check membership')
      if (existing) {
        res.status(200).json({ groupId: groupData.id, userId: user.id })
        return
      }

      const membership = {
        id: `gm_${nanoid(6)}`,
        group_id: groupData.id,
        user_id: user.id,
        role: 'member',
        opt_out_of_unlock: false
      }
      const { error: memberError } = await supabase
        .from('group_members')
        .upsert(membership, { onConflict: 'group_id,user_id', ignoreDuplicates: true })
      handleSupabaseError(memberError, 'Failed to join group')

      res.status(201).json({ groupId: groupData.id, userId: user.id })
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message })
    }
  }
  app.post('/v1/groups/join', joinGroup)
  app.post('/v1/groups/:id/join', joinGroup)

  app.get('/v1/leaderboard', async (req, res) => {
    try {
      const scope = req.query.scope || 'daily'
      const groupId = req.query.groupId
      if (!['daily', 'weekly'].includes(scope)) throw new HttpError(400, 'Invalid leaderboard scope')
      if (typeof groupId !== 'string' || !groupId) throw new HttpError(400, 'A groupId is required')
      await requireMembership(groupId, req.authUser.id)

      const rangeDays = scope === 'weekly' ? 7 : 1
      const dateRange = lastNDates(rangeDays)
      const { data: membersData, error: membersError } = await supabase
        .from('group_members')
        .select('user_id')
        .eq('group_id', groupId)
      handleSupabaseError(membersError, 'Failed to load group members')
      const userIds = (membersData || []).map(entry => entry.user_id)

      if (!userIds.length) {
        res.json({ scope, groupId, entries: [] })
        return
      }

      const { data: stepsData, error: stepsError } = await supabase
        .from('steps')
        .select('*')
        .in('user_id', userIds)
        .eq('source', 'healthkit')
        .in('date', dateRange)
      handleSupabaseError(stepsError, 'Failed to load steps')

      const totals = new Map(userIds.map(id => [id, 0]))
      for (const row of stepsData || []) {
        totals.set(row.user_id, (totals.get(row.user_id) || 0) + row.steps)
      }

      const { data: usersData, error: usersError } = await supabase
        .from('users')
        .select('id,name')
        .in('id', userIds)
      handleSupabaseError(usersError, 'Failed to load users')
      const users = (usersData || []).map(row => ({ id: row.id, name: publicName(row.name) }))

      const entries = users.map(user => ({
        userId: user.id,
        name: user.name,
        steps: totals.get(user.id) || 0
      })).sort((a, b) => b.steps - a.steps)

      res.json({ scope, groupId, entries })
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
    res.status(error.status || 500).json({ error: error.message || 'Unexpected error' })
  })

  return app
}
