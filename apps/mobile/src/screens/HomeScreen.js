import { useCallback, useEffect, useState } from 'react'
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import ProgressBar from '../components/ProgressBar'
import PrimaryButton from '../components/PrimaryButton'
import ScreenHeader from '../components/ScreenHeader'
import { useApp } from '../context/AppContext'
import { useHealthSync } from '../context/HealthSyncContext'
import { getStepsToday, localDateKey } from '../services/api'
import { colors, radius, spacing } from '../theme'

const HomeScreen = () => {
  const { user } = useApp()
  const health = useHealthSync()
  const [stored, setStored] = useState(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try {
      setStored(await getStepsToday())
      setError('')
    } catch (err) {
      setError(err.message || 'Could not load your saved steps.')
    }
  }, [])
  useEffect(() => { load() }, [load, health.lastSyncedAt])

  const today = localDateKey()
  const current = health.result?.today === today ? health.result.todaySteps : null
  const saved = stored?.date === today ? stored.steps : null
  const stepsToday = current ?? saved
  const goal = user.dailyGoal || 8000
  const progress = stepsToday === null ? 0 : Math.min(1, stepsToday / goal)

  return (
    <View style={styles.container}>
      <ScreenHeader title="Today" subtitle={`Welcome back, ${user.name}`} />
      <ScrollView contentContainerStyle={styles.scroll} refreshControl={
        <RefreshControl refreshing={health.busy} tintColor={colors.accent} onRefresh={async () => {
          if (health.connected) await health.sync()
          await load()
        }} />
      }>
        <View style={[styles.card, styles.progressCard]}>
          <Text style={styles.label}>Today's steps</Text>
          <Text style={styles.bigNumber}>{stepsToday === null ? '—' : stepsToday.toLocaleString()}</Text>
          <Text style={styles.helper}>{stepsToday === null ? 'No step data available yet' : `${goal.toLocaleString()} step goal · ${Math.round(progress * 100)}%`}</Text>
          <ProgressBar progress={progress} />
          {current === null && saved !== null ? <Text style={styles.helper}>Last saved total</Text> : null}
          {stepsToday !== null && progress >= 1 ? <Text style={styles.accent}>Daily goal reached!</Text> : null}
        </View>
        <View style={styles.card}>
          <Text style={styles.label}>Apple Health</Text>
          <Text style={styles.status}>{health.connected === null ? 'Checking…' : health.connected ? 'Automatic sync enabled' : 'Not connected on this device'}</Text>
          <Text style={styles.helper}>{health.lastSyncedAt ? `Last synced ${new Date(health.lastSyncedAt).toLocaleString()}` : 'Connect to import up to seven days of step totals. Only totals are shared with groups you join.'}</Text>
          {health.message ? <Text style={styles.helper}>{health.message}</Text> : null}
          {health.connected ? <Text style={styles.helper}>Syncs about every 10 minutes while Lockstep is open.</Text> : null}
          <PrimaryButton label={health.busy ? 'Syncing…' : health.connected ? 'Sync steps' : 'Connect Apple Health'}
            onPress={health.connected ? health.sync : health.connect} disabled={health.busy || health.connected === null} />
          {error ? <Text style={styles.helper}>{error}</Text> : null}
        </View>
      </ScrollView>
    </View>
  )
}
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scroll: { padding: spacing.lg, gap: spacing.lg },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: colors.border, gap: spacing.sm },
  progressCard: { borderColor: colors.accentSoft },
  label: { fontSize: 13, textTransform: 'uppercase', letterSpacing: 1, color: colors.textSecondary },
  bigNumber: { fontSize: 48, fontWeight: '700', color: colors.textPrimary },
  status: { fontSize: 18, fontWeight: '700', color: colors.textPrimary },
  helper: { fontSize: 13, color: colors.textSecondary, lineHeight: 20 },
  accent: { color: colors.accent, fontSize: 14 }
})
export default HomeScreen
