import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, Keyboard, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import GroupHeader from '../components/GroupHeader'
import PrimaryButton from '../components/PrimaryButton'
import ReportModal from '../components/ReportModal'
import { validateGroupName } from '../services/authValidation'
import useGroupQuery from '../hooks/useGroupQuery'
import { useApp } from '../context/AppContext'
import { getGroup, leaveGroup, renameGroup, rotateGroupInvite } from '../services/api'
import { colors, radius, spacing } from '../theme'

export default function GroupSettingsScreen({ navigation, route }) {
  const { groupId } = route.params
  const { user, moderationVersion } = useApp()
  const query = useGroupQuery(() => getGroup(groupId, user.id), `${user.id}:${groupId}:${moderationVersion}`)
  const group = query.data
  const [name, setName] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [reporting, setReporting] = useState(false)
  const saving = useRef(false)
  useEffect(() => { if (group) setName(group.name) }, [group?.name])
  const perform = async action => {
    if (saving.current) return
    saving.current = true
    setBusy(true)
    setError('')
    setNotice('')
    Keyboard.dismiss()
    try { await action() }
    catch (err) { setError(err.message || 'Something went wrong. Try again.') }
    finally { saving.current = false; setBusy(false) }
  }
  const save = () => perform(async () => {
    const invalid = validateGroupName(name)
    if (invalid) throw new Error(invalid)
    const result = await renameGroup(groupId, name.trim(), user.id)
    setName(result.name)
    setNotice('Group name updated.')
    query.refresh()
  })
  const rotate = () => Alert.alert('Change invitation code?', 'Old codes will stop working. Current members will stay in the group.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Change code', onPress: () => perform(async () => {
      await rotateGroupInvite(groupId, user.id)
      setNotice('Invitation changed.')
      query.refresh()
    }) }
  ])
  const leave = () => Alert.alert('Leave group?', group?.role === 'owner'
    ? 'Ownership passes to the longest-standing remaining member and the invitation changes. If nobody remains, the group is deleted. Your personal steps are kept.'
    : 'You will lose access to this leaderboard. Your personal steps are kept.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Leave', style: 'destructive', onPress: () => perform(async () => {
      await leaveGroup(groupId, user.id)
      if (navigation.isFocused()) navigation.popToTop()
    }) }
  ])
  return <View style={styles.container}>
    {reporting && group ? <ReportModal target={{ groupId, name: group.name }} userId={user.id} onClose={() => setReporting(false)}
      onReported={result => { setReporting(false); setNotice(result.duplicate ? 'This group already has a pending report from you.' : 'Report submitted privately to Lockstep moderators.') }} /> : null}
    <GroupHeader title={group?.role === 'owner' ? 'Group settings' : 'Membership'} subtitle={group?.name} onBack={() => navigation.goBack()} />
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scroll}>
        {query.loading ? <ActivityIndicator color={colors.accent} /> : null}
        {query.error ? <><Text style={styles.error}>{query.error}</Text><PrimaryButton label="Try again" variant="ghost" onPress={query.refresh} /></> : null}
        {group?.role === 'owner' ? <>
          <View style={styles.card}>
            <Text style={styles.label}>Group name</Text>
            <TextInput style={styles.input} accessibilityLabel="Group name" value={name} onChangeText={setName} editable={!busy}
              maxLength={50} autoCorrect={false} spellCheck={false} keyboardAppearance="dark" autoComplete="off" textContentType="none"
              returnKeyType="done" onSubmitEditing={() => { if (!busy && name.trim() && name.trim() !== group.name) save() }} />
            <PrimaryButton label="Save name" disabled={busy || !name.trim() || name.trim() === group.name} onPress={save} />
          </View>
          <View style={styles.card}>
            <Text style={styles.label}>Invitation code</Text>
            <Text selectable style={styles.code}>{group.inviteCode || 'Unavailable'}</Text>
            <Text style={styles.helper}>Change the code to invalidate previously shared invitations.</Text>
            <PrimaryButton label="Change invitation code" variant="ghost" disabled={busy || !group.inviteCode} onPress={rotate} />
          </View>
        </> : null}
        {notice ? <Text style={styles.notice}>{notice}</Text> : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {group ? <View style={styles.card}>
          <Text style={styles.label}>Safety and membership</Text>
          <PrimaryButton label="Report group" variant="ghost" disabled={busy} onPress={() => setReporting(true)} />
          <Text style={styles.helper}>Leaving won't delete your personal step history.</Text>
          <Text accessibilityRole="button" onPress={busy ? undefined : leave} style={styles.leave}>Leave group</Text>
        </View> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  </View>
}
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scroll: { padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xl },
  card: { borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, padding: spacing.md, gap: spacing.sm },
  label: { fontWeight: '700', color: colors.textPrimary, fontSize: 16 },
  helper: { color: colors.textSecondary, lineHeight: 20, fontSize: 13 },
  input: { minHeight: 48, borderWidth: 1, borderRadius: radius.md, borderColor: colors.border, backgroundColor: colors.surfaceAlt, color: colors.textPrimary, padding: spacing.sm, fontSize: 16 },
  code: { padding: spacing.sm, color: colors.textPrimary, backgroundColor: colors.surfaceAlt, borderRadius: radius.sm, fontSize: 14 },
  leave: { color: colors.danger, fontWeight: '700', textAlign: 'center', padding: spacing.sm, fontSize: 15 },
  notice: { color: colors.accent }, error: { color: colors.danger }
})
