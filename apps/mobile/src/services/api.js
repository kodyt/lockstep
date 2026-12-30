import { supabase } from './supabase'

const API_BASE = (process.env.EXPO_PUBLIC_API_BASE || 'http://localhost:4000/v1').replace(/\/$/, '')

export class ApiError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

const request = async (path, { expectedUserId, ...options } = {}) => {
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
export const updateProfile = name => request('/me', {
  method: 'PATCH',
  body: JSON.stringify({ name })
})
export const localDateKey = (date = new Date()) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
export const getDashboard = () => request(`/dashboard?today=${localDateKey()}`)
export const getApps = () => request('/apps')
// Bind pending group actions to the account that initiated them. The API
// still derives all identity from the verified token, never from the client.
export const getGroups = expectedUserId => request('/groups', { expectedUserId })
export const createGroup = (name, expectedUserId) => request('/groups', {
  expectedUserId, method: 'POST', body: JSON.stringify({ name })
})
export const joinGroup = (inviteCode, expectedUserId) => request('/groups/join', {
  expectedUserId, method: 'POST', body: JSON.stringify({ inviteCode })
})
export const leaveGroup = (groupId, expectedUserId) => request(`/groups/${encodeURIComponent(groupId)}/leave`, { expectedUserId, method: 'POST' })
export const rotateGroupInvite = (groupId, expectedUserId) => request(`/groups/${encodeURIComponent(groupId)}/invite/rotate`, { expectedUserId, method: 'POST' })
export const getAppGroups = () => request('/app-groups')
export const getLeaderboard = (scope = 'daily', groupId, expectedUserId) => {
  if (!groupId) throw new ApiError('Select a group to view its leaderboard.', 400)
  return request(`/leaderboard?scope=${encodeURIComponent(scope)}&groupId=${encodeURIComponent(groupId)}&today=${localDateKey()}`, { expectedUserId })
}
export const getProfile = () => request(`/profile?today=${localDateKey()}`)
export const getStepsToday = () => request(`/steps/today?today=${localDateKey()}`)
export const uploadDailySteps = (userId, { today, entries }) => request('/steps/sync', {
  method: 'POST',
  // Expected identity prevents a pending read from uploading to a different
  // account if sign-out/sign-in occurs mid-sync. The server still verifies it.
  body: JSON.stringify({ userId, today, entries })
})
export const useGraceUnlock = () => request('/grace-unlock', { method: 'POST' })
