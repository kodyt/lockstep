import { StyleSheet, Text, View } from 'react-native'
import { colors, radius, spacing } from '../theme'
import { dateLabel, formatSteps } from '../services/progressStats'

const HEIGHT = 142

export default function StepHistoryChart({ entries, goal }) {
  if (!entries.length) return null
  const max = Math.max(goal, 1, ...entries.map(entry => entry.steps ?? 0))
  const isWeek = entries.length <= 7
  const goalY = HEIGHT * (1 - goal / max)
  return <View style={styles.chart}>
    <View style={styles.legend}>
      <View style={styles.legendItem}><View style={styles.goalKey} /><Text style={styles.legendText}>Goal {formatSteps(goal)}</Text></View>
      <View style={styles.legendItem}><View style={styles.missingKey} /><Text style={styles.legendText}>No data</Text></View>
    </View>
    <View style={styles.plot}>
      <View pointerEvents="none" accessible={false} style={[styles.goalLine, { top: goalY }]} />
      <View style={[styles.bars, !isWeek && { gap: 3 }]}>
        {entries.map(({ date, steps }, index) => {
          const height = steps === null ? 0 : Math.max(3, steps / max * HEIGHT)
          const last = index === entries.length - 1
          return <View key={date} accessible accessibilityLabel={dateLabel(date, { month: 'short', day: 'numeric' }) + ': ' + (steps === null ? 'no step data' : formatSteps(steps) + ' steps')}
            style={styles.day}>
            {steps === null
              ? <View style={styles.missing} />
              : <View style={[styles.bar, { height, backgroundColor: steps >= goal || last ? colors.accent : '#507B76' }]} />}
          </View>
        })}
      </View>
    </View>
    {isWeek ? <View style={[styles.labels, { gap: spacing.xs }]}>
      {entries.map(({ date }) => <Text key={date} style={styles.dayLabel} numberOfLines={1} adjustsFontSizeToFit>
        {dateLabel(date, { weekday: 'short' })}
      </Text>)}
    </View> : <View style={styles.monthLabels}>
      <Text style={styles.legendText}>{dateLabel(entries[0].date, { month: 'short', day: 'numeric' })}</Text>
      <Text style={styles.legendText}>{dateLabel(entries.at(-1).date, { month: 'short', day: 'numeric' })}</Text>
    </View>}
  </View>
}

const styles = StyleSheet.create({
  chart: { gap: spacing.xs },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginBottom: spacing.xs },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  goalKey: { width: 15, borderTopWidth: 1, borderColor: colors.textSecondary, borderStyle: 'dashed' },
  missingKey: { width: 8, height: 4, borderRadius: 2, backgroundColor: colors.textSecondary },
  legendText: { fontSize: 12, color: colors.textSecondary },
  plot: { position: 'relative', height: HEIGHT, borderBottomWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  goalLine: { position: 'absolute', left: 0, right: 0, borderTopWidth: 1, borderColor: colors.textSecondary, borderStyle: 'dashed', opacity: 0.8 },
  bars: { position: 'absolute', left: 0, right: 0, bottom: 0, top: 0, flexDirection: 'row', alignItems: 'flex-end', gap: spacing.xs },
  day: { flex: 1, height: '100%', justifyContent: 'flex-end', alignItems: 'center' },
  bar: { width: '100%', maxWidth: 46, borderTopLeftRadius: 5, borderTopRightRadius: 5 },
  missing: { width: '55%', maxWidth: 18, height: 3, borderRadius: radius.sm, marginBottom: 2, backgroundColor: colors.textSecondary },
  labels: { flexDirection: 'row' },
  dayLabel: { flex: 1, fontSize: 12, color: colors.textSecondary, textAlign: 'center' },
  monthLabels: { flexDirection: 'row', justifyContent: 'space-between' }
})
