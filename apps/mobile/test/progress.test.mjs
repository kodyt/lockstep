import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeHistory, elapsedWeekDays, summarizeHistory, goalProgress, groupPreview, formatSteps } from '../src/services/progressStats.js'

test('date range is chronological, retains zero, fills missing days, and overlays only current synced data', () => {
  const today = '2026-03-10'
  const entries = [{ date: today, steps: 4000 }, { date: '2026-03-08', steps: 0 }]
  assert.deepEqual(normalizeHistory(entries, today, 3, { today, todaySteps: 5000 }), [
    { date: '2026-03-08', steps: 0 }, { date: '2026-03-09', steps: null }, { date: today, steps: 5000 }
  ])
  assert.equal(normalizeHistory(entries, today, 3, { today: '2026-03-09', todaySteps: 5000 }).at(-1).steps, 4000)
  assert.equal(normalizeHistory(entries, today, 3, { today, todaySteps: null }).at(-1).steps, 4000)
  assert.equal(normalizeHistory([], '2024-03-01', 2)[0].date, '2024-02-29')
  assert.equal(normalizeHistory([], '2027-01-01', 30)[0].date, '2026-12-03')
})

test('week-to-date follows Monday to Sunday independent of year boundary', () => {
  assert.equal(elapsedWeekDays('2026-12-28'), 1)
  assert.equal(elapsedWeekDays('2027-01-01'), 5)
  assert.equal(elapsedWeekDays('2027-01-03'), 7)
  assert.equal(elapsedWeekDays('2027-01-04'), 1)
})

test('statistics preserve true zero and exclude missing data from the average', () => {
  assert.deepEqual(summarizeHistory([{ steps: 0 }, { steps: 8000 }, { steps: null }, { steps: 10000 }], 8000), {
    total: 18000, average: 6000, best: 10000, goalsReached: 2, measuredDays: 3, days: 4
  })
  assert.deepEqual(summarizeHistory([{ steps: null }], 8000), {
    total: null, average: null, best: null, goalsReached: 0, measuredDays: 0, days: 1
  })
  assert.equal(summarizeHistory([{ steps: 0 }], 8000).total, 0)
  assert.equal(formatSteps(null), '—')
  assert.deepEqual(goalProgress(10000, 8000), { fraction: 1, percent: 125, remaining: 0 })
  assert.deepEqual(goalProgress(null, 8000), { fraction: 0, percent: null, remaining: null })
})

test('group summaries honor ties, zero and missing steps', () => {
  const entries = [
    { userId: 'one', rank: 1, steps: 1000 }, { userId: 'two', rank: 1, steps: 1000 },
    { userId: 'me', rank: 3, steps: 700 }, { userId: 'zero', rank: 4, steps: 0 },
    { userId: 'missing', rank: null, steps: null }
  ]
  assert.deepEqual(groupPreview({ entries }, 'me'), { rank: 3, detail: '300 steps behind first' })
  assert.deepEqual(groupPreview({ entries }, 'one'), { rank: 1, detail: 'Tied for first today' })
  assert.equal(groupPreview({ entries }, 'zero').rank, 4)
  assert.deepEqual(groupPreview({ entries }, 'missing'), { rank: null, detail: 'No steps synced today' })
})
