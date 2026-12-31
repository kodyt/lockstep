// Foreground-only scheduling. Opening a leaderboard or resuming the app can
// request an earlier sync, but automatic requests are coalesced and throttled.
export const HEALTH_SYNC_INTERVAL_MS = 10 * 60 * 1000
export const HEALTH_SYNC_MIN_GAP_MS = 60 * 1000
export const LEADERBOARD_REFRESH_INTERVAL_MS = 60 * 1000

export function shouldAutoSync({ connected, appState, lastAttemptAt, now = Date.now() }) {
  return connected === true && appState === 'active'
    && (lastAttemptAt === null || now - lastAttemptAt >= HEALTH_SYNC_MIN_GAP_MS || now < lastAttemptAt)
}
