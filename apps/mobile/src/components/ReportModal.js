import { useRef, useState } from 'react'
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { MaterialCommunityIcons } from '@expo/vector-icons'
import PrimaryButton from './PrimaryButton'
import { submitModerationReport } from '../services/api'
import { colors, radius, spacing } from '../theme'

const reasons = [
  ['inappropriate_name', 'Inappropriate name'],
  ['harassment', 'Harassment or bullying'],
  ['impersonation', 'Impersonation'],
  ['spam', 'Spam or disruption'],
  ['other', 'Other concern']
]

// Mount only while a report is being composed; never retain report text across
// targets or account changes. Confirmation stays in the calling screen.
export default function ReportModal({ target, userId, onClose, onReported }) {
  const [reason, setReason] = useState(null)
  const [details, setDetails] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const submit = async () => {
    if (pending.current || !reason) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const result = await submitModerationReport({
        groupId: target.groupId, targetUserId: target.userId ?? null, reason, details
      }, userId)
      onReported(result)
    } catch (err) { setError(err.message || 'Could not submit your report. Try again.') }
    finally { pending.current = false; setBusy(false) }
  }
  return <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={() => { if (!pending.current) onClose() }}>
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
          <View style={styles.heading}>
            <View style={{ flex: 1, gap: 5 }}>
              <Text accessibilityRole="header" style={styles.title}>Report {target.userId ? 'member' : 'group'}</Text>
              <Text style={styles.helper}>{target.name}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Close report" onPress={onClose} disabled={busy} style={styles.close}>
              <MaterialCommunityIcons name="close" size={24} color={colors.textPrimary} />
            </Pressable>
          </View>
          <Text style={styles.helper}>Reports are private to Lockstep moderators. Choose the reason that best describes your concern.</Text>
          <View style={styles.options} accessibilityRole="radiogroup">
            {reasons.map(([value, label]) => <Pressable key={value} accessibilityRole="radio"
              accessibilityState={{ checked: reason === value, disabled: busy }} disabled={busy}
              onPress={() => setReason(value)} style={[styles.option, reason === value && styles.selected]}>
              <MaterialCommunityIcons name={reason === value ? 'radiobox-marked' : 'radiobox-blank'} size={22}
                color={reason === value ? colors.accent : colors.textSecondary} />
              <Text style={styles.optionText}>{label}</Text>
            </Pressable>)}
          </View>
          <Text style={styles.label}>Additional details (optional)</Text>
          <TextInput accessibilityLabel="Additional details" multiline maxLength={300} value={details} onChangeText={setDetails}
            editable={!busy} textAlignVertical="top" style={styles.input} placeholder="Describe what happened" placeholderTextColor={colors.textSecondary} />
          <Text style={styles.helper}>Do not include medical information, contact details, passwords or invitation codes. {details.length}/300</Text>
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
          <PrimaryButton label={busy ? 'Submitting…' : 'Submit report'} onPress={submit} disabled={busy || !reason} />
          <PrimaryButton label="Cancel" variant="ghost" onPress={onClose} disabled={busy} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  </Modal>
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.md },
  heading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { fontSize: 27, fontWeight: '800', color: colors.textPrimary },
  helper: { fontSize: 13, lineHeight: 20, color: colors.textSecondary },
  close: { height: 44, width: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  options: { gap: spacing.xs },
  option: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48, padding: spacing.sm,
    backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border },
  selected: { borderColor: colors.accent },
  optionText: { color: colors.textPrimary, fontWeight: '600', flex: 1, fontSize: 15 },
  label: { color: colors.textPrimary, fontWeight: '600', fontSize: 14 },
  input: { minHeight: 96, padding: spacing.sm, backgroundColor: colors.surface, borderColor: colors.border,
    borderWidth: 1, borderRadius: radius.md, color: colors.textPrimary, fontSize: 15 },
  error: { color: colors.danger, lineHeight: 20 }
})
