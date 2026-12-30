import { StyleSheet, Text, View } from 'react-native'
import { colors, radius, spacing } from '../theme'

const LeaderboardRow = ({ rank, name, steps, daysSynced, role, highlight, weekly }) => {
  const hasData = steps !== null
  const coverage = !hasData ? 'No steps synced' : weekly ? `${daysSynced} of 7 days synced` : null
  return (
    <View style={[styles.row, highlight && styles.highlight]}>
      <View style={[styles.rankBox, rank === 1 && styles.firstRank]}>
        <Text style={[styles.rank, rank === 1 && styles.firstText]}>{rank ?? '—'}</Text>
      </View>
      <View style={styles.copy}>
        <Text style={styles.name} numberOfLines={2}>{name}{highlight ? ' (you)' : ''}</Text>
        {role === 'owner' || coverage ? <Text style={styles.detail}>{[role === 'owner' ? 'Owner' : null, coverage].filter(Boolean).join(' · ')}</Text> : null}
      </View>
      <View style={styles.total}>
        <Text style={[styles.steps, highlight && hasData && styles.firstText]}>{hasData ? steps.toLocaleString() : '—'}</Text>
        <Text style={styles.detail}>{hasData ? 'steps' : 'no data'}</Text>
      </View>
    </View>
  )
}
const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 66, gap: spacing.sm, paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  highlight: { backgroundColor: 'rgba(108, 246, 178, 0.07)', borderRadius: radius.sm },
  rankBox: { width: 34, height: 34, borderRadius: radius.sm, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  firstRank: { backgroundColor: 'rgba(108, 246, 178, 0.12)' },
  rank: { fontSize: 15, fontWeight: '700', color: colors.textSecondary },
  firstText: { color: colors.accent },
  copy: { flex: 1, gap: 4 },
  name: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  total: { alignItems: 'flex-end', gap: 3 },
  steps: { fontSize: 17, fontWeight: '700', fontVariant: ['tabular-nums'], color: colors.textPrimary },
  detail: { fontSize: 11, color: colors.textSecondary }
})
export default LeaderboardRow
