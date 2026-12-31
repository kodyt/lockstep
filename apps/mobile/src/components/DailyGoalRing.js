import { MaterialCommunityIcons } from '@expo/vector-icons'
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { colors } from '../theme'
import { formatSteps, goalProgress } from '../services/progressStats'

// A native-view segmented ring keeps this release independent of a new chart
// package or CocoaPods changes. The exact step count/percentage is displayed.
const SEGMENTS = 72
export default function DailyGoalRing({ steps, goal }) {
  const { width } = useWindowDimensions()
  const size = Math.min(244, Math.max(192, width - 82))
  const radius = size / 2 - 12
  const { fraction, percent, remaining } = goalProgress(steps, goal)
  const reached = remaining === 0
  const segments = Math.round(fraction * SEGMENTS)
  return <View accessible accessibilityLabel={steps === null
    ? 'Today’s steps: no data. Goal ' + formatSteps(goal)
    : formatSteps(steps) + ' steps of a ' + formatSteps(goal) + ' step goal, ' + percent + ' percent'}
    style={[styles.ring, { width: size, height: size }]}>
    {Array.from({ length: SEGMENTS }, (_, i) => {
      const angle = i * 360 / SEGMENTS
      const theta = angle * Math.PI / 180
      return <View key={i} style={[
        styles.mark,
        { left: size / 2 + Math.sin(theta) * radius - 2.3, top: size / 2 - Math.cos(theta) * radius - 6,
          transform: [{ rotate: angle + 'deg' }], backgroundColor: i < segments ? colors.accent : '#34435A' }
      ]} />
    })}
    <View style={[styles.center, { width: size - 42, height: size - 42 }]}>
      <MaterialCommunityIcons name={reached ? 'check-circle-outline' : 'shoe-print'} color={colors.accent} size={25} />
      <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.45}>{formatSteps(steps)}</Text>
      <Text style={styles.goal} numberOfLines={1} adjustsFontSizeToFit>of {formatSteps(goal)} steps</Text>
      <Text style={styles.percent}>{percent === null ? 'No data yet' : reached ? 'Goal reached' : percent + '% complete'}</Text>
    </View>
  </View>
}

const styles = StyleSheet.create({
  ring: { alignSelf: 'center', alignItems: 'center', justifyContent: 'center' },
  mark: { position: 'absolute', width: 4.6, height: 12, borderRadius: 2.3 },
  center: { alignItems: 'center', justifyContent: 'center', gap: 3, paddingHorizontal: 7 },
  value: { fontSize: 45, fontWeight: '800', letterSpacing: -1.8, color: colors.textPrimary, fontVariant: ['tabular-nums'], textAlign: 'center', width: '100%' },
  goal: { fontSize: 14, color: colors.textSecondary, textAlign: 'center' },
  percent: { fontSize: 13, fontWeight: '700', color: colors.accent, textAlign: 'center', marginTop: 3 }
})
