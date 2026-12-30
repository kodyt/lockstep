import { publicName } from './auth.js'

// Competition ranking: equal known totals tie (1, 1, 3). A real measured
// zero is ranked; a member who has not synced data is displayed unranked.
export function rankLeaderboard(rows) {
  const entries = rows.map(row => ({
    userId: row.user_id,
    name: publicName(row.name),
    role: row.role === 'owner' ? 'owner' : 'member',
    steps: row.steps === null ? null : Number(row.steps),
    daysSynced: Number(row.days_synced)
  })).sort((a, b) => {
    if (a.steps === null && b.steps !== null) return 1
    if (b.steps === null && a.steps !== null) return -1
    return (b.steps ?? 0) - (a.steps ?? 0) || a.name.localeCompare(b.name) || a.userId.localeCompare(b.userId)
  })
  let previousSteps = null
  let previousRank = null
  return entries.map((entry, index) => {
    if (entry.steps === null) return { ...entry, rank: null }
    const rank = entry.steps === previousSteps ? previousRank : index + 1
    previousSteps = entry.steps
    previousRank = rank
    return { ...entry, rank }
  })
}
