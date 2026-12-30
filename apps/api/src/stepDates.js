import { HttpError } from './auth.js'

// Date keys are calendar labels, not timestamps. Use UTC only for arithmetic
// on them, so DST and the server's own timezone cannot change the labels.
export function parseDateKey(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const millis = Date.parse(`${value}T00:00:00.000Z`)
  return Number.isFinite(millis) && new Date(millis).toISOString().slice(0, 10) === value ? millis : null
}
export function calendarDates(today, days) {
  const start = parseDateKey(today)
  return Array.from({ length: days }, (_, i) => new Date(start - i * 86400000).toISOString().slice(0, 10))
}
export function checkedToday(value, now = new Date()) {
  const utcToday = now.toISOString().slice(0, 10)
  if (value === undefined) return utcToday
  const day = parseDateKey(value)
  if (day === null || Math.abs(day - parseDateKey(utcToday)) > 86400000) {
    throw new HttpError(400, 'Invalid local date')
  }
  return value
}
export function validateHealthSync(body, now = new Date()) {
  if (!body || typeof body.today !== 'string' || !Array.isArray(body.entries) ||
      body.entries.length < 1 || body.entries.length > 7) {
    throw new HttpError(400, 'Provide the local date and 1–7 daily step totals')
  }
  const today = checkedToday(body.today, now)
  const allowed = new Set(calendarDates(today, 7))
  const seen = new Set()
  for (const item of body.entries) {
    if (!item || !allowed.has(item.date) || seen.has(item.date) ||
        !Number.isSafeInteger(item.steps) || item.steps < 0 || item.steps > 2147483647) {
      throw new HttpError(400, 'Each daily total must have a unique recent date and non-negative integer steps')
    }
    seen.add(item.date)
  }
  return body.entries.map(({ date, steps }) => ({ date, steps }))
}
