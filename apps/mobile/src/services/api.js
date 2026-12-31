import { supabase } from './supabase'

const configuredBase = process.env.EXPO_PUBLIC_API_BASE
const projectUrl = (process.env.EXPO_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '')
// Development retains the local Express server. A release build never sends
// account/health data over HTTP or to the simulator's localhost.
const hostedBase = projectUrl.startsWith('https://') ? `${projectUrl}/functions/v1/api/v1` : ''
const API_BASE = (__DEV__ ? configuredBase || 'http://localhost:4000/v1' : configuredBase?.startsWith('https://') ? configuredBase : hostedBase).replace(/\/$/, '')
export const privacyPolicyUrl = () => `${API_BASE}/privacy`
export const supportUrl = () => `${API_BASE}/support`
export const communityGuidelinesUrl = () => `${API_BASE}/community-guidelines`

export class ApiError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

const request = async (path, { expectedUserId, ...options } = {}) => {
  if (!API_BASE) throw new ApiError('The release API is not configured.', 503)
  const { data, error } = await supabase.auth.getSession()
  if (error) throw new ApiError('Could not restore your session. Please sign in again.', 401)
  if (!data.session?.access_token) throw new ApiError('Please sign in to continue.', 401)
  if (expectedUserId && data.session.user?.id !== expectedUserId) throw new ApiError('Account changed. Please sign in again.', 403)

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 15000)
  try {
    const response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...options.headers,
        Authorization: `Bearer ${data.session.access_token}`
      },
      signal: controller.signal
    })
    const payload = await response.json().catch(() => null)
    if (!response.ok) {
      throw new ApiError(payload?.error || `Request failed (${response.status})`, response.status)
    }
    if (payload === null) throw new ApiError('Invalid response from Lockstep.', 502)
    return payload
  } catch (err) {
    if (err instanceof ApiError) throw err
    throw new ApiError('Cannot reach Lockstep. Check your connection and try again.', 503)
  } finally {
    clearTimeout(timeout)
  }
}

// Identity is determined exclusively by the server from the access token.
export const ensureUserRecord = () => request('/me')
export const updateProfile = (name, expectedUserId) => request('/me', {
  expectedUserId,
  method: 'PATCH',
  body: JSON.stringify({ name })
})
export const localDateKey = (date = new Date()) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
export const getDashboard = () => request(`/dashboard?today=${localDateKey()}`)
export const getApps = () => request('/apps')
// Bind pending group actions to the account that initiated them. The API
// still derives all identity from the verified token, never from the client.
export const getGroups = expectedUserId => request('/groups', { expectedUserId })
export const getGroup = (groupId, expectedUserId) => request(`/groups/${encodeURIComponent(groupId)}`, { expectedUserId })
export const renameGroup = (groupId, name, expectedUserId) => request(`/groups/${encodeURIComponent(groupId)}`, {
  expectedUserId, method: 'PATCH', body: JSON.stringify({ name })
})
export const createGroup = (name, expectedUserId) => request('/groups', {
  expectedUserId, method: 'POST', body: JSON.stringify({ name })
})
export const joinGroup = (inviteCode, expectedUserId) => request('/groups/join', {
  expectedUserId, method: 'POST', body: JSON.stringify({ inviteCode })
})
export const leaveGroup = (groupId, expectedUserId) => request(`/groups/${encodeURIComponent(groupId)}/leave`, { expectedUserId, method: 'POST' })
export const rotateGroupInvite = (groupId, expectedUserId) => request(`/groups/${encodeURIComponent(groupId)}/invite/rotate`, { expectedUserId, method: 'POST' })
export const getAppGroups = () => request('/app-groups')
export const getLeaderboard = (scope = 'daily', groupId, expectedUserId, today = localDateKey()) => {
  if (!groupId) throw new ApiError('Select a group to view its leaderboard.', 400)
  return request(`/leaderboard?scope=${encodeURIComponent(scope)}&groupId=${encodeURIComponent(groupId)}&today=${encodeURIComponent(today)}`, { expectedUserId })
}
export const deleteAccount = expectedUserId => request('/me', {
  expectedUserId, method: 'DELETE', body: JSON.stringify({ confirm: 'DELETE' })
})
export const getProfile = (expectedUserId, today = localDateKey()) => request(`/profile?today=${encodeURIComponent(today)}`, { expectedUserId })
export const getStepsToday = () => request(`/steps/today?today=${localDateKey()}`)
export const uploadDailySteps = (userId, { today, entries }) => request('/steps/sync', {
  method: 'POST',
  // Expected identity prevents a pending read from uploading to a different
  // account if sign-out/sign-in occurs mid-sync. The server still verifies it.
  expectedUserId: userId,
  body: JSON.stringify({ userId, today, entries })
})
export const useGraceUnlock = () => request('/grace-unlock', { method: 'POST' })


export const submitModerationReport = (report, expectedUserId) => request('/moderation/reports', {
  expectedUserId, method: 'POST', body: JSON.stringify(report)
})
export const blockMember = (groupId, targetUserId, expectedUserId) => request('/moderation/blocks', {
  expectedUserId, method: 'POST', body: JSON.stringify({ groupId, targetUserId })
})
export const getBlockedUsers = expectedUserId => request('/moderation/blocks', { expectedUserId })
export const unblockMember = (targetUserId, expectedUserId) => request('/moderation/blocks/' + encodeURIComponent(targetUserId), {
  expectedUserId, method: 'DELETE'
})
