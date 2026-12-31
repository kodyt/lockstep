import { useRef, useState } from 'react'
import { Keyboard, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import GroupHeader from '../components/GroupHeader'
import PrimaryButton from '../components/PrimaryButton'
import { useApp } from '../context/AppContext'
import { createGroup, joinGroup } from '../services/api'
import { validateGroupName } from '../services/authValidation'
import { colors, radius, spacing } from '../theme'

const normalizeInvite = value => {
  const text = value.trim()
  return (/(?:^|\s)Invite code:\s*([a-z0-9-]{1,100})\s*$/i.exec(text)?.[1] || text).trim()
}
export default function GroupFormScreen({ navigation, route }) {
  const { user } = useApp()
  const create = route.params.mode === 'create'
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const saving = useRef(false)
  const submit = async () => {
    if (saving.current) return
    const input = create ? value.trim() : normalizeInvite(value)
    const invalid = create ? validateGroupName(input) : (!input || input.length > 100 || /\s/.test(input)) && 'Paste a valid invitation code.'
    if (invalid) {
      setError(invalid)
      return
    }
    saving.current = true
    setBusy(true)
    setError('')
    Keyboard.dismiss()
    try {
      const result = create ? await createGroup(input, user.id) : await joinGroup(input, user.id)
      if (navigation.isFocused()) navigation.replace('GroupLeaderboard', { groupId: create ? result.id : result.groupId })
    } catch (err) { setError(err.message) }
    finally { saving.current = false; setBusy(false) }
  }
  return <View style={styles.container}>
    <GroupHeader title={create ? 'Create group' : 'Join group'} onBack={() => navigation.goBack()} />
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <Text style={styles.helper}>{create ? 'Create a private step competition with a respectful name. You can invite friends after creating the group.' : 'Paste a code or the full invitation from a group member. Members can see your daily and weekly step totals.'}</Text>
        <Text style={styles.label}>{create ? 'Group name' : 'Invitation code'}</Text>
        <TextInput style={styles.input} value={value} onChangeText={setValue} editable={!busy}
          accessibilityLabel={create ? 'Group name' : 'Invitation code'}
          placeholder={create ? 'e.g. Weekend walkers' : 'Paste invitation code'} placeholderTextColor={colors.textSecondary}
          maxLength={create ? 50 : 500} autoCorrect={false} spellCheck={false} keyboardAppearance="dark"
          autoCapitalize={create ? 'sentences' : 'none'} autoComplete="off" textContentType="none" returnKeyType="done" onSubmitEditing={submit} />
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <PrimaryButton label={busy ? 'Working…' : create ? 'Create group' : 'Join group'} onPress={submit} disabled={busy || !value.trim()} />
      </ScrollView>
    </KeyboardAvoidingView>
  </View>
}
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.md },
  helper: { color: colors.textSecondary, fontSize: 15, lineHeight: 23 },
  label: { color: colors.textPrimary, fontWeight: '600', fontSize: 14 },
  input: { minHeight: 50, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.surfaceAlt, color: colors.textPrimary, padding: spacing.sm, fontSize: 16 },
  error: { color: colors.danger }
})
