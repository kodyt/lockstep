import { useState } from 'react'
import { ActivityIndicator, ScrollView, Share, StyleSheet, Text, View } from 'react-native'
import GroupHeader from '../components/GroupHeader'
import PrimaryButton from '../components/PrimaryButton'
import useGroupQuery from '../hooks/useGroupQuery'
import { useApp } from '../context/AppContext'
import { getGroup } from '../services/api'
import { colors, radius, spacing } from '../theme'

export default function GroupInviteScreen({ navigation, route }) {
  const { groupId } = route.params
  const { user, moderationVersion } = useApp()
  const query = useGroupQuery(() => getGroup(groupId, user.id), `${user.id}:${groupId}:${moderationVersion}`)
  const [shareError, setShareError] = useState('')
  const group = query.data
  const share = async () => {
    if (!group?.inviteCode) return
    setShareError('')
    try {
      await Share.share({ message: `Join my Lockstep group: ${group.name}\n\nOpen Lockstep, choose Leaderboard → Join group and enter this code.\nInvite code: ${group.inviteCode}` })
    } catch { setShareError('Could not open the share sheet. You can select and copy the code instead.') }
  }
  return <View style={styles.container}>
    <GroupHeader title="Invite friends" subtitle={group?.name} onBack={() => navigation.goBack()} />
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.helper}>Share the invitation or have friends enter the code in Leaderboard → Join group.</Text>
      {query.loading ? <ActivityIndicator color={colors.accent} /> : query.error ? <>
        <Text style={styles.error}>{query.error}</Text><PrimaryButton label="Try again" variant="ghost" onPress={query.refresh} />
      </> : group?.inviteCode ? <View style={styles.card}>
        <Text style={styles.label}>Invitation code</Text>
        <Text selectable style={styles.code}>{group.inviteCode}</Text>
        <PrimaryButton label="Share invitation" onPress={share} />
      </View> : <Text style={styles.error}>No invitation available.</Text>}
      {shareError ? <Text style={styles.error}>{shareError}</Text> : null}
    </ScrollView>
  </View>
}
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.md },
  card: { borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, padding: spacing.md, gap: spacing.md },
  label: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
  helper: { color: colors.textSecondary, fontSize: 15, lineHeight: 23 },
  code: { backgroundColor: colors.surfaceAlt, borderRadius: radius.md, padding: spacing.md, color: colors.textPrimary, fontSize: 16, fontVariant: ['tabular-nums'] },
  error: { color: colors.danger, lineHeight: 20 }
})
