import { useState } from 'react'
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import PrimaryButton from '../components/PrimaryButton'
import ScreenHeader from '../components/ScreenHeader'
import { useApp } from '../context/AppContext'
import { deleteAccount, privacyPolicyUrl, supportUrl, updateProfile } from '../services/api'
import { useHealthSync } from '../context/HealthSyncContext'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { supabase } from '../services/supabase'
import { colors, radius, spacing } from '../theme'

const ProfileScreen = () => {
  const { user, setUser } = useApp()
  const [name, setName] = useState(user?.name || '')
  const [savingName, setSavingName] = useState(false)
  const [accountMessage, setAccountMessage] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [deletionError, setDeletionError] = useState('')
  const health = useHealthSync()

  const saveName = async () => {
    if (savingName) return
    setSavingName(true)
    setAccountMessage('')
    try {
      const updated = await updateProfile(name.trim())
      setUser(updated)
      setName(updated.name)
      setAccountMessage('Display name saved.')
    } catch (err) {
      setAccountMessage(err.message || 'Could not save your name.')
    } finally {
      setSavingName(false)
    }
  }

  const confirmDelete = () => Alert.alert('Permanently delete your account?',
    'Your Lockstep account, personal step history, and memberships will be deleted. Groups you own pass to remaining members or are removed if empty. Your Apple Health data stays on your iPhone. This cannot be undone.',
    [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete account', style: 'destructive', onPress: async () => {
      setDeleting(true)
      setDeletionError('')
      try {
        await deleteAccount(user.id)
        await AsyncStorage.multiRemove([`@lockstep/health-sync:${user.id}`, `@lockstep/health-sync:${user.id}:last-sync`, `@lockstep/onboarding-complete:${user.id}`]).catch(() => {})
        const { error } = await supabase.auth.signOut({ scope: 'local' })
        if (error) setDeletionError('Account deleted. Please log out to clear the local session.')
      } catch (error) {
        setDeletionError(error.message || 'Account deletion could not be confirmed.')
      } finally { setDeleting(false) }
    } }])
  const openPrivacy = async () => {
    try { await Linking.openURL(privacyPolicyUrl()) }
    catch { setAccountMessage('Could not open the privacy policy.') }
  }

  return (
    <View style={styles.container}>
      <ScreenHeader title="Profile" subtitle="Your account and preferences" />
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
        <View style={styles.card}>
          <Text style={styles.label}>Account</Text>
          <Text style={styles.helper}>Your display name and shared step totals are visible to members of your groups.</Text>
          <TextInput
            style={styles.nameInput}
            placeholder="Display name"
            placeholderTextColor={colors.textSecondary}
            maxLength={50}
            value={name}
            onChangeText={setName}
            editable={!savingName && !deleting}
            autoCorrect={false} spellCheck={false} keyboardAppearance="dark" autoComplete="off" textContentType="none"
          />
          <PrimaryButton label={savingName ? 'Saving…' : 'Save display name'} onPress={saveName} />
          {accountMessage ? <Text style={styles.helper}>{accountMessage}</Text> : null}
        </View>
        <View style={styles.card}>
          <Text style={styles.label}>Apple Health</Text>
          <Text style={styles.helper}>{health.connected ? 'Automatically syncs while Lockstep is open, about every 10 minutes.' : 'Connect Apple Health to upload your step totals.'}</Text>
          {health.lastSyncedAt ? <Text style={styles.helper}>Last synced {new Date(health.lastSyncedAt).toLocaleString()}</Text> : null}
          {health.message ? <Text style={styles.helper}>{health.message}</Text> : null}
          <PrimaryButton label={health.busy ? 'Working…' : health.connected ? 'Sync steps' : 'Connect Apple Health'}
            onPress={health.connected ? health.sync : health.connect} disabled={health.busy || health.connected === null} />
          {health.connected ? <PrimaryButton label="Stop syncing on this device" variant="ghost"
            onPress={health.disconnect} disabled={health.busy} /> : null}
          <Text style={styles.helper}>Stopping sync does not delete past totals. You can manage read permissions in Apple Health.</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.label}>Settings</Text>
          <PrimaryButton label="Log out" variant="ghost" disabled={deleting} onPress={async () => {
            const { error } = await supabase.auth.signOut()
            if (error) setAccountMessage(error.message)
          }} />
        </View>

        <View style={styles.card}>
          <Text style={styles.label}>Legal</Text>
          <PrimaryButton label="Privacy policy" variant="ghost" onPress={openPrivacy} />
          <PrimaryButton label="Contact support" variant="ghost" onPress={() => Linking.openURL(supportUrl()).catch(() => setAccountMessage('Could not open the support page.'))} />
          <Text style={styles.helper}>Delete your Lockstep account and associated step history.</Text>
          <Pressable accessibilityRole="button" disabled={deleting || health.busy} onPress={confirmDelete} style={{ padding: spacing.sm }}>
            <Text style={{ color: colors.danger, fontWeight: '700', textAlign: 'center' }}>{deleting ? 'Deleting…' : 'Delete account'}</Text>
          </Pressable>
          {deletionError ? <Text style={{ color: colors.danger }}>{deletionError}</Text> : null}
        </View>
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  nameInput: {
    padding: spacing.sm, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.md, color: colors.textPrimary
  },
  container: {
    flex: 1,
    backgroundColor: colors.background
  },
  scroll: {
    padding: spacing.lg,
    gap: spacing.lg
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm
  },
  label: {
    fontSize: 12,
    textTransform: 'uppercase',
    letterSpacing: 1,
    color: colors.textSecondary
  },
  helper: {
    fontSize: 12,
    color: colors.textSecondary
  },
  inlineButtons: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm
  }
})

export default ProfileScreen
