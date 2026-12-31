import { useState } from 'react'
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { MaterialCommunityIcons } from '@expo/vector-icons'
import { LinearGradient } from 'expo-linear-gradient'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import DailyGoalRing from '../components/DailyGoalRing'
import ProgressStat from '../components/ProgressStat'
import PrimaryButton from '../components/PrimaryButton'
import useGroupQuery from '../hooks/useGroupQuery'
import useLocalDateKey from '../hooks/useLocalDateKey'
import { useApp } from '../context/AppContext'
import { useHealthSync } from '../context/HealthSyncContext'
import { getGroups, getLeaderboard, getProfile } from '../services/api'
import { dateLabel, elapsedWeekDays, formatSteps, goalProgress, groupPreview, normalizeHistory, summarizeHistory } from '../services/progressStats'
import { colors, radius, spacing } from '../theme'

const MAX_GROUP_PREVIEWS = 2

async function loadGroupPreviews(userId, today) {
  const groups = await getGroups(userId)
  const previews = await Promise.allSettled(groups.slice(0, MAX_GROUP_PREVIEWS).map(group => getLeaderboard('daily', group.id, userId, today)))
  return {
    groups: groups.slice(0, MAX_GROUP_PREVIEWS).flatMap((group, index) => {
      const result = previews[index]
      if (result.status === 'fulfilled') return [{ group, ...groupPreview(result.value, userId) }]
      if ([403, 404].includes(result.reason?.status)) return [] // membership may have changed
      return [{ group, rank: null, detail: 'Rank unavailable · view leaderboard' }]
    }),
    count: groups.length
  }
}

export default function HomeScreen({ navigation }) {
  const { user, moderationVersion } = useApp()
  const health = useHealthSync()
  const { top } = useSafeAreaInsets()
  const today = useLocalDateKey()
  const [pulling, setPulling] = useState(false)
  const profile = useGroupQuery(() => getProfile(user.id, today), user.id + ':' + today, {
    refreshKey: health.lastSyncedAt, keepPreviousData: true
  })
  const groups = useGroupQuery(() => loadGroupPreviews(user.id, today), user.id + ':' + today + ':' + moderationVersion, {
    refreshKey: health.lastSyncedAt, keepPreviousData: true
  })
  const goal = profile.data?.user?.dailyGoal || user.dailyGoal || 8000
  const history = normalizeHistory(profile.data?.history, today, elapsedWeekDays(today), health.result)
  const week = summarizeHistory(history, goal)
  const steps = history.at(-1)?.steps ?? null
  const { remaining } = goalProgress(steps, goal)
  const freshToday = health.result?.today === today && Number.isFinite(health.result.todaySteps)
  const showGroups = () => navigation.navigate('Leaderboard', { screen: 'GroupDirectory' })
  const openGroup = group => navigation.navigate('Leaderboard', { screen: 'GroupLeaderboard', params: { groupId: group.id }, initial: false })

  const refresh = async () => {
    if (pulling) return
    setPulling(true)
    try {
      if (health.connected) await health.sync()
      profile.refresh()
      groups.refresh()
    } finally { setPulling(false) }
  }

  return <View style={styles.container}>
    <ScrollView contentContainerStyle={[styles.content, { paddingTop: top + spacing.md }]}
      refreshControl={<RefreshControl refreshing={pulling} tintColor={colors.accent} onRefresh={refresh} />}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={styles.date}>{dateLabel(today, { weekday: 'long', month: 'long', day: 'numeric' })}</Text>
          <Text accessibilityRole="header" style={styles.greeting} numberOfLines={2}>Hey, {user.name}</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Open profile" hitSlop={4}
          onPress={() => navigation.navigate('Profile')} style={styles.avatar}>
          <MaterialCommunityIcons name="account-outline" size={25} color={colors.accent} />
        </Pressable>
      </View>

      <LinearGradient colors={['#1D3040', '#151E2E']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
        <View style={styles.heroTitle}>
          <Text style={styles.sectionTitle}>Today’s steps</Text>
          {profile.loading && !freshToday ? <ActivityIndicator size="small" color={colors.accent} /> : null}
          {steps !== null && remaining === 0 ? <MaterialCommunityIcons name="trophy-outline" color={colors.accent} size={23} /> : null}
        </View>
        <DailyGoalRing steps={steps} goal={goal} />
        <Text style={[styles.heroHint, remaining === 0 && { color: colors.accent }]}>
          {remaining === null ? (profile.loading ? 'Loading your progress…' : 'Connect or sync Apple Health to see today’s steps.')
            : remaining === 0 ? 'You reached your daily goal!' : formatSteps(remaining) + ' steps to reach your goal'}
        </Text>
        {steps !== null && !freshToday ? <Text style={styles.saved}>Last saved total</Text> : null}
      </LinearGradient>

      {profile.error ? <View style={styles.notice}>
        <Text style={styles.helper}>{profile.error}</Text>
        <PrimaryButton label="Retry progress" variant="ghost" onPress={profile.refresh} />
      </View> : null}

      <View style={styles.row}>
        <ProgressStat label="Goal streak" value={profile.data ? String(profile.data.streaks?.current ?? 0) + ' days' : '—'}
          icon="fire" tone={colors.warning} />
        <ProgressStat label="This week" value={formatSteps(week.total)} icon="chart-line"
          note={week.measuredDays > 0 && week.measuredDays < week.days ? week.measuredDays + ' of ' + week.days + ' days synced' : undefined} />
      </View>

      <Pressable accessibilityRole="button" onPress={() => navigation.navigate('Progress')}
        style={({ pressed }) => [styles.progressLink, pressed && { opacity: 0.7 }]}>
        <Text style={styles.link}>View your progress</Text>
        <MaterialCommunityIcons name="chevron-right" size={21} color={colors.accent} />
      </Pressable>

      <View style={styles.sectionHeader}>
        <Text accessibilityRole="header" style={styles.sectionTitle}>Your groups</Text>
        <Pressable accessibilityRole="button" onPress={showGroups} hitSlop={8}><Text style={styles.link}>See all</Text></Pressable>
      </View>
      {groups.loading ? <ActivityIndicator color={colors.accent} /> : groups.error ? <View style={styles.notice}>
        <Text style={styles.helper}>{groups.error}</Text>
        <PrimaryButton label="Retry groups" variant="ghost" onPress={groups.refresh} />
      </View> : groups.data?.groups?.length ? groups.data.groups.map(({ group, rank, detail }) =>
        <Pressable key={group.id} accessibilityRole="button" accessibilityLabel={group.name + ', ' + (rank === null ? '' : 'rank ' + rank + ', ') + detail}
          onPress={() => openGroup(group)} style={({ pressed }) => [styles.groupCard, pressed && { backgroundColor: colors.surfaceAlt }]}>
          <View style={styles.groupIcon}><MaterialCommunityIcons name="trophy-outline" color={colors.accent} size={24} /></View>
          <View style={styles.groupCopy}>
            <Text style={styles.groupName} numberOfLines={2}>{group.name}</Text>
            <Text style={styles.helper} numberOfLines={2}>{detail}</Text>
          </View>
          {rank !== null ? <Text style={styles.rank}>#{rank}</Text> : <MaterialCommunityIcons name="chevron-right" size={22} color={colors.textSecondary} />}
        </Pressable>
      ) : <View style={styles.notice}>
        <Text style={styles.groupName}>Move with friends</Text>
        <Text style={styles.helper}>Create or join a private group to compare steps.</Text>
        <PrimaryButton label="Find a group" onPress={showGroups} />
      </View>}

      <View style={styles.healthCard}>
        <View style={styles.healthHeader}>
          <View style={styles.healthIcon}><MaterialCommunityIcons name={health.connected ? 'heart-pulse' : 'heart-outline'} size={24} color={health.connected ? colors.accent : colors.textSecondary} /></View>
          <View style={styles.groupCopy}>
            <Text style={styles.groupName}>Apple Health</Text>
            <Text style={styles.helper}>{health.connected === null ? 'Checking connection…' : health.connected ? 'Automatic sync enabled' : 'Not connected on this device'}</Text>
          </View>
          {health.connected ? <MaterialCommunityIcons name="check-circle" size={19} color={colors.accent} /> : null}
        </View>
        <Text style={styles.helper}>{health.lastSyncedAt
          ? 'Last synced ' + new Date(health.lastSyncedAt).toLocaleString()
          : health.connected ? 'Waiting for your first successful sync.' : 'Connect to share only your daily step totals.'}</Text>
        {health.connected ? <Text style={styles.helper}>Syncs about every 10 minutes while Lockstep is open.</Text> : null}
        {health.message ? <Text style={styles.helper}>{health.message}</Text> : null}
        <PrimaryButton label={health.busy ? 'Syncing…' : health.connected ? 'Sync now' : 'Connect Apple Health'}
          variant={health.connected ? 'ghost' : 'primary'} onPress={health.connected ? health.sync : health.connect}
          disabled={health.busy || health.connected === null} />
      </View>
    </ScrollView>
  </View>
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xl, gap: spacing.md },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: 4 },
  headerText: { flex: 1, minWidth: 0, gap: 4 },
  date: { color: colors.textSecondary, fontSize: 13, fontWeight: '500' },
  greeting: { fontSize: 30, color: colors.textPrimary, fontWeight: '800', letterSpacing: -0.7 },
  avatar: { alignItems: 'center', justifyContent: 'center', width: 46, height: 46, borderRadius: 23, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  hero: { borderRadius: radius.xl, borderWidth: 1, borderColor: '#35594D', padding: spacing.md, gap: 8, alignItems: 'center' },
  heroTitle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', alignSelf: 'stretch', paddingHorizontal: 4 },
  sectionTitle: { color: colors.textPrimary, fontSize: 19, fontWeight: '700' },
  heroHint: { color: colors.textPrimary, fontWeight: '600', textAlign: 'center', fontSize: 14, paddingHorizontal: 4 },
  saved: { color: colors.textSecondary, fontSize: 12, textAlign: 'center' },
  row: { flexDirection: 'row', gap: spacing.sm },
  progressLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 44 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 },
  link: { color: colors.accent, fontSize: 14, fontWeight: '700' },
  notice: { borderRadius: radius.lg, padding: spacing.md, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, gap: spacing.sm },
  groupCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 80, padding: spacing.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg },
  groupIcon: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: 'rgba(108,246,178,0.10)', alignItems: 'center', justifyContent: 'center' },
  groupCopy: { flex: 1, minWidth: 0, gap: 5 },
  groupName: { color: colors.textPrimary, fontSize: 16, fontWeight: '700' },
  helper: { fontSize: 13, lineHeight: 19, color: colors.textSecondary },
  rank: { fontSize: 22, fontWeight: '800', color: colors.accent },
  healthCard: { padding: spacing.md, gap: spacing.sm, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  healthHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  healthIcon: { width: 44, height: 44, backgroundColor: colors.surfaceAlt, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' }
})
