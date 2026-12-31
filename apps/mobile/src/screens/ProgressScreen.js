import { useState } from 'react'
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { MaterialCommunityIcons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import ProgressStat from '../components/ProgressStat'
import StepHistoryChart from '../components/StepHistoryChart'
import PrimaryButton from '../components/PrimaryButton'
import useGroupQuery from '../hooks/useGroupQuery'
import useLocalDateKey from '../hooks/useLocalDateKey'
import { useApp } from '../context/AppContext'
import { useHealthSync } from '../context/HealthSyncContext'
import { getProfile } from '../services/api'
import { dateLabel, formatSteps, normalizeHistory, summarizeHistory } from '../services/progressStats'
import { colors, radius, spacing } from '../theme'

export default function ProgressScreen({ navigation }) {
  const { user } = useApp()
  const health = useHealthSync()
  const { top } = useSafeAreaInsets()
  const today = useLocalDateKey()
  const [period, setPeriod] = useState(7)
  const [pulling, setPulling] = useState(false)
  const profile = useGroupQuery(() => getProfile(user.id, today), user.id + ':' + today, {
    refreshKey: health.lastSyncedAt, keepPreviousData: true
  })
  const data = profile.data
  const goal = data?.user?.dailyGoal || user.dailyGoal || 8000
  const monthlyAvailable = Array.isArray(data?.history30)
  // An older API only reports seven days. Never mislabel the other 23 days as
  // missing health data: disable the monthly range until the API is updated.
  const days = period === 30 && monthlyAvailable ? 30 : 7
  const history = normalizeHistory(days === 30 ? data?.history30 : data?.history, today, days, health.result)
  const stats = summarizeHistory(history, goal)
  const refresh = async () => {
    if (pulling) return
    setPulling(true)
    try {
      if (health.connected) await health.sync()
      profile.refresh()
    } finally { setPulling(false) }
  }

  return <View style={styles.container}>
    <ScrollView contentContainerStyle={[styles.content, { paddingTop: top + spacing.md }]}
      refreshControl={<RefreshControl onRefresh={refresh} refreshing={pulling} tintColor={colors.accent} />}>
      <View style={{ gap: 5 }}>
        <Text accessibilityRole="header" style={styles.title}>Progress</Text>
        <Text style={styles.subtitle}>Your steps over time</Text>
      </View>
      <View style={styles.segment} accessibilityRole="tablist">
        {[7, 30].map(value => {
          const disabled = value === 30 && !monthlyAvailable
          return <Pressable key={value} accessibilityRole="tab" accessibilityState={{ selected: days === value, disabled }}
            disabled={disabled} onPress={() => setPeriod(value)} style={[styles.tab, days === value && styles.selected, disabled && { opacity: 0.45 }]}>
            <Text style={[styles.tabText, days === value && { color: colors.background }]}>{value} days</Text>
          </Pressable>
        })}
      </View>
      {data && !monthlyAvailable ? <Text style={styles.helper}>30-day history will be available when the service is updated.</Text> : null}
      {profile.error ? <View style={styles.card}>
        <Text style={styles.helper}>{profile.error}</Text>
        <PrimaryButton variant="ghost" label="Try again" onPress={profile.refresh} />
      </View> : profile.loading ? <ActivityIndicator color={colors.accent} style={{ padding: spacing.xl }} /> : <>
        <View style={styles.card}>
          <Text style={styles.range}>{dateLabel(history[0].date, { month: 'short', day: 'numeric' })} – {dateLabel(today, { month: 'short', day: 'numeric', year: 'numeric' })}</Text>
          <View style={styles.overview}>
            <View style={styles.summary}>
              <Text style={styles.helper}>Total steps</Text>
              <Text style={styles.summaryValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}>{formatSteps(stats.total)}</Text>
            </View>
            <View style={styles.summary}>
              <Text style={styles.helper}>Daily average</Text>
              <Text style={styles.summaryValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}>{formatSteps(stats.average)}</Text>
            </View>
          </View>
          <StepHistoryChart entries={history} goal={goal} />
          <Text style={styles.helper}>{stats.measuredDays} of {stats.days} days synced{stats.measuredDays > 0 && stats.measuredDays < stats.days ? ' · average uses synced days only' : ''}</Text>
          {stats.measuredDays === 0 ? <View style={styles.empty}>
            <Text style={styles.helper}>Your step history will appear here after you sync Apple Health.</Text>
            <PrimaryButton label={health.connected ? 'Sync steps' : 'Connect Apple Health'} disabled={health.busy || health.connected === null}
              onPress={health.connected ? health.sync : health.connect} />
          </View> : null}
          {health.message ? <Text style={styles.helper}>{health.message}</Text> : null}
        </View>
        <View style={styles.row}>
          <ProgressStat label="Best day" value={formatSteps(stats.best)} note={days + '-day period'} icon="trophy-outline" tone={colors.warning} />
          <ProgressStat label="Goals reached" value={stats.measuredDays === 0 ? '—' : stats.goalsReached + ' / ' + stats.days}
            note={stats.measuredDays < stats.days ? 'Progress from synced days' : undefined} icon="target" />
        </View>
        <View style={styles.row}>
          <ProgressStat label="Current goal streak" value={data ? (data.streaks?.current ?? 0) + ' days' : '—'} icon="fire" tone={colors.warning} />
          <ProgressStat label="Best goal streak" value={data ? (data.streaks?.best ?? 0) + ' days' : '—'} note="Last 30 days" icon="medal-outline" />
        </View>
        {data?.personalRecords?.bestDay !== null && data?.personalRecords?.bestDay !== undefined ? <View style={styles.record}>
          <MaterialCommunityIcons name="star-circle-outline" size={26} color={colors.warning}/>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={styles.recordTitle}>All-time best day</Text>
            <Text style={styles.helper}>Your highest saved daily total</Text>
          </View>
          <Text style={styles.recordValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}>{formatSteps(data.personalRecords.bestDay)}</Text>
        </View> : null}
        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.section}>Daily breakdown</Text>
          {[...history].reverse().map(({ date, steps }) => <View key={date} style={styles.dayRow}>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={styles.dayText}>{date === today ? 'Today' : dateLabel(date, { weekday: 'short', month: 'short', day: 'numeric' })}</Text>
              <Text style={styles.helper}>{date === today ? dateLabel(date, { month: 'short', day: 'numeric' }) : steps === null ? 'No data' : steps >= goal ? 'Goal reached' : 'Steps synced'}</Text>
            </View>
            {steps !== null && steps >= goal ? <MaterialCommunityIcons name="check-circle-outline" color={colors.accent} size={19} /> : null}
            <Text style={styles.dayTotal}>{formatSteps(steps)}</Text>
          </View>)}
        </View>
      </>}
      <Pressable accessibilityRole="button" style={styles.syncLink} onPress={() => navigation.navigate('Home')}>
        <Text style={styles.linkText}>Apple Health connection and sync status</Text>
        <MaterialCommunityIcons name="chevron-right" size={22} color={colors.accent} />
      </Pressable>
    </ScrollView>
  </View>
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xl, gap: spacing.md },
  title: { color: colors.textPrimary, fontSize: 30, fontWeight: '800', letterSpacing: -0.7 },
  subtitle: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  segment: { flexDirection: 'row', borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: 4, gap: 4, backgroundColor: colors.surface },
  tab: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm },
  selected: { backgroundColor: colors.accent },
  tabText: { fontSize: 15, fontWeight: '700', color: colors.textSecondary },
  card: { padding: spacing.md, gap: spacing.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  range: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  overview: { flexDirection: 'row', gap: spacing.md },
  summary: { flex: 1, minWidth: 0, gap: 4 },
  summaryValue: { fontSize: 27, fontWeight: '800', color: colors.textPrimary, fontVariant: ['tabular-nums'], letterSpacing: -0.6 },
  helper: { color: colors.textSecondary, fontSize: 12, lineHeight: 18 },
  empty: { gap: spacing.sm },
  row: { flexDirection: 'row', gap: spacing.sm },
  record: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  recordTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
  recordValue: { fontSize: 20, flexShrink: 1, color: colors.warning, fontWeight: '800', fontVariant: ['tabular-nums'] },
  section: { color: colors.textPrimary, fontSize: 18, fontWeight: '700' },
  dayRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border, paddingVertical: 6 },
  dayText: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  dayTotal: { color: colors.textPrimary, fontVariant: ['tabular-nums'], fontSize: 16, fontWeight: '700', textAlign: 'right' },
  syncLink: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.xs, paddingHorizontal: 4 },
  linkText: { color: colors.accent, fontSize: 14, fontWeight: '600', flex: 1 }
})
