import { StyleSheet, Text, View } from 'react-native'
import PrimaryButton from '../components/PrimaryButton'
import { useHealthSync } from '../context/HealthSyncContext'
import { colors, radius, spacing } from '../theme'

const OnboardingScreen = ({ onFinish }) => {
  const health = useHealthSync()
  return (
    <View style={styles.container}>
      <View style={styles.card}>
        <Text style={styles.title}>Connect Apple Health</Text>
        <Text style={styles.body}>
          Import your daily steps from Apple Health, including compatible devices that write steps there.
          Lockstep sends your daily totals for the past seven days to your account. Members of groups you join can see your totals.
        </Text>
        <Text style={styles.body}>While Lockstep is open, steps sync automatically about every 10 minutes. You can disconnect Apple Health at any time in Profile.</Text>
        {health.connected === true ? <Text style={styles.message}>Sync enabled on this device.</Text> : null}
        {health.message ? <Text style={styles.message}>{health.message}</Text> : null}
      </View>
      <View style={styles.actions}>
        {health.connected !== true ? <PrimaryButton
          label={health.busy ? 'Connecting…' : 'Connect Apple Health'}
          onPress={health.connect} disabled={health.busy || health.connected === null}
        /> : null}
        <PrimaryButton label={health.connected ? 'Continue' : 'Finish later'}
          variant={health.connected ? 'primary' : 'ghost'} onPress={onFinish} disabled={health.busy} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: spacing.lg, backgroundColor: colors.background, justifyContent: 'center' },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: colors.border, gap: spacing.md },
  title: { fontSize: 24, fontWeight: '700', color: colors.textPrimary },
  body: { fontSize: 14, color: colors.textSecondary, lineHeight: 21 },
  message: { color: colors.accent, fontSize: 13, lineHeight: 19 },
  actions: { marginTop: spacing.lg, gap: spacing.sm }
})
export default OnboardingScreen
