// Date keys are local calendar labels. UTC arithmetic on those labels avoids
// DST jumps and the difference between the server and device time zones.
const DAY = 86400000
const parse = value => Date.parse(value + 'T00:00:00.000Z')
export const dateLabel = (value, options) =>
  new Date(parse(value)).toLocaleDateString(undefined, { ...options, timeZone: 'UTC' })

export const formatSteps = value => Number.isFinite(value) ? value.toLocaleString() : '—'

export function normalizeHistory(history, today, days, current = null) {
  const known = new Map((history || []).map(entry => [entry.date,
    Number.isFinite(entry.steps) && entry.steps >= 0 ? entry.steps : null]))
  if (current?.today === today && Number.isFinite(current.todaySteps) && current.todaySteps >= 0) {
    known.set(today, current.todaySteps)
  }
  return Array.from({ length: days }, (_, index) => {
    const date = new Date(parse(today) - (days - index - 1) * DAY).toISOString().slice(0, 10)
    return { date, steps: known.get(date) ?? null }
  })
}

export function elapsedWeekDays(today) {
  return (new Date(parse(today)).getUTCDay() + 6) % 7 + 1
}

export function summarizeHistory(history, goal) {
  const measured = history.filter(entry => Number.isFinite(entry.steps))
  const total = measured.length ? measured.reduce((sum, entry) => sum + entry.steps, 0) : null
  return {
    total,
    average: total === null ? null : Math.round(total / measured.length),
    best: measured.length ? Math.max(...measured.map(entry => entry.steps)) : null,
    goalsReached: measured.filter(entry => entry.steps >= goal).length,
    measuredDays: measured.length,
    days: history.length
  }
}

export function goalProgress(steps, goal) {
  if (!Number.isFinite(steps) || !Number.isFinite(goal) || goal <= 0) return { fraction: 0, percent: null, remaining: null }
  return { fraction: Math.min(1, Math.max(0, steps / goal)), percent: Math.round(steps / goal * 100), remaining: Math.max(0, goal - steps) }
}

export function groupPreview(board, userId) {
  const entries = board?.entries || []
  const mine = entries.find(entry => entry.userId === userId)
  if (!mine || mine.rank === null || !Number.isFinite(mine.steps)) return { rank: null, detail: 'No steps synced today' }
  const first = entries.find(entry => entry.rank === 1)
  if (mine.rank === 1) return { rank: 1, detail: entries.filter(entry => entry.rank === 1).length > 1 ? 'Tied for first today' : 'Leading today' }
  const gap = first && Number.isFinite(first.steps) ? Math.max(0, first.steps - mine.steps) : null
  return { rank: mine.rank, detail: gap === null ? 'Today’s rank' : formatSteps(gap) + ' steps behind first' }
}
