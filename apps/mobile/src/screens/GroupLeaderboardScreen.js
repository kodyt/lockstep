import { useCallback, useState } from 'react'
import { useFocusEffect } from '@react-navigation/native'
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import GroupHeader, { GroupIconButton } from '../components/GroupHeader'
import LeaderboardRow from '../components/LeaderboardRow'
import PrimaryButton from '../components/PrimaryButton'
import useGroupQuery from '../hooks/useGroupQuery'
import { useApp } from '../context/AppContext'
import { useHealthSync } from '../context/HealthSyncContext'
import { getGroup, getLeaderboard, localDateKey } from '../services/api'
import { colors, radius, spacing } from '../theme'
import { LEADERBOARD_REFRESH_INTERVAL_MS } from '../services/healthSyncSchedule'

const dateLabel = date => {
  const parts = date.split('-').map(Number)
  return new Date(parts[0], parts[1] - 1, parts[2]).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export default function GroupLeaderboardScreen({ navigation, route }) {
  const { groupId } = route.params
  const { user } = useApp()
  const health = useHealthSync()
  const [scope, setScope] = useState('daily')
  const [pulling, setPulling] = useState(false)
  const syncIfDue = health.syncIfDue
  useFocusEffect(useCallback(() => { syncIfDue() }, [syncIfDue]))
  const detail = useGroupQuery(() => getGroup(groupId, user.id), `${user.id}:${groupId}`)
  const group = detail.data
  const ranking = useGroupQuery(() => getLeaderboard(scope, groupId, user.id),
    `${user.id}:${groupId}:${scope}:${localDateKey()}`,
    { refreshKey: health.lastSyncedAt, refreshIntervalMs: LEADERBOARD_REFRESH_INTERVAL_MS, keepPreviousData: true })
  const board = ranking.data
  const refresh = () => { detail.refresh(); ranking.refresh() }
  const pullRefresh = async () => {
    if (pulling) return
    setPulling(true)
    try {
      if (health.connected) await health.sync()
      refresh()
    } finally {
      setPulling(false)
    }
  }
  return <View style={styles.container}>
    <GroupHeader title={group?.name || 'Group leaderboard'} subtitle={group ? `${group.memberCount} ${group.memberCount === 1 ? 'member' : 'members'}` : undefined} onBack={() => navigation.goBack()}>
      {group ? <>
        <GroupIconButton icon="share-variant-outline" label="Invite friends" onPress={() => navigation.navigate('GroupInvite', { groupId })} />
        <GroupIconButton icon={group.role === 'owner' ? 'cog-outline' : 'dots-horizontal'} label={group.role === 'owner' ? 'Group settings' : 'Membership options'}
          onPress={() => navigation.navigate('GroupSettings', { groupId })} />
      </> : null}
    </GroupHeader>
    <ScrollView contentContainerStyle={styles.scroll} refreshControl={<RefreshControl refreshing={pulling || detail.loading || ranking.loading} onRefresh={pullRefresh} tintColor={colors.accent} />}>
      <View style={styles.segment} accessibilityRole="tablist">
        {[['daily', 'Today'], ['weekly', 'This week']].map(([value, label]) => <Pressable key={value} accessibilityRole="tab"
          accessibilityState={{ selected: scope === value }} onPress={() => setScope(value)}
          style={[styles.segmentItem, scope === value && styles.activeSegment]}>
          <Text style={[styles.segmentText, scope === value && styles.activeText]}>{label}</Text>
        </Pressable>)}
      </View>
      {detail.error || ranking.error ? <View style={styles.card}>
        <Text style={styles.error}>{detail.error || ranking.error}</Text>
        <PrimaryButton label="Try again" variant="ghost" onPress={refresh} />
      </View> : detail.loading || ranking.loading ? <ActivityIndicator color={colors.accent} style={styles.loader} /> : group && board ? <>
        <View style={styles.meta}>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={styles.date}>{scope === 'weekly' ? `${dateLabel(board.startDate)} – ${dateLabel(board.periodEndDate || board.endDate)}` : dateLabel(board.endDate)}</Text>
            <Text style={styles.helper}>{scope === 'weekly' ? 'Monday–Sunday · Week to date' : 'Daily steps'}</Text>
          </View>
          <Text style={styles.helper}>Updated {new Date(board.fetchedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</Text>
        </View>
        <View style={styles.card}>
          <View style={styles.columns}>
            <Text style={styles.columnLabel}>RANK</Text>
            <Text style={[styles.columnLabel, { flex: 1 }]}>MEMBER</Text>
            <Text style={styles.columnLabel}>STEPS</Text>
          </View>
          {board.entries.map(entry => <LeaderboardRow key={entry.userId} rank={entry.rank} name={entry.name}
            steps={entry.steps} daysSynced={entry.daysSynced} daysInRange={board.daysInRange}
            weekly={scope === 'weekly'} highlight={entry.userId === user.id} />)}
          {!board.entries.some(entry => entry.steps !== null) ? <Text style={styles.empty}>No steps synced for this period yet.</Text> : null}
        </View>
      </> : null}
      {health.connected ? <PrimaryButton label={health.busy ? 'Syncing…' : 'Sync my steps'} variant="ghost" disabled={health.busy}
        onPress={async () => { await health.sync(); ranking.refresh() }} /> : null}
      <Text style={styles.helper}>{health.connected
        ? 'Your steps sync automatically while Lockstep is open. Rankings refresh every minute as members sync their own steps.'
        : 'Rankings refresh every minute. Connect Apple Health from Home to share your steps.'}</Text>
      {health.message ? <Text style={styles.helper}>{health.message}</Text> : null}
    </ScrollView>
  </View>
}
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scroll: { padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.md },
  segment: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: radius.md, padding: 4, gap: 4, borderWidth: 1, borderColor: colors.border },
  segmentItem: { flex: 1, minHeight: 43, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm },
  activeSegment: { backgroundColor: colors.accent },
  segmentText: { fontSize: 15, fontWeight: '700', color: colors.textSecondary },
  activeText: { color: colors.background },
  meta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.xs },
  date: { color: colors.textPrimary, fontWeight: '700', fontSize: 15 },
  helper: { fontSize: 12, color: colors.textSecondary, lineHeight: 18 },
  card: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, padding: spacing.sm, gap: 3 },
  columns: { flexDirection: 'row', gap: spacing.md, alignItems: 'center', paddingHorizontal: spacing.xs, paddingVertical: spacing.sm },
  columnLabel: { color: colors.textSecondary, fontSize: 10, letterSpacing: 0.6, fontWeight: '700' },
  empty: { fontSize: 13, color: colors.textSecondary, textAlign: 'center', padding: spacing.md },
  loader: { padding: spacing.xl },
  error: { color: colors.danger, lineHeight: 20 },
})
