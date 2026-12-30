import { useState } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { MaterialCommunityIcons } from '@expo/vector-icons'
import { supabase } from '../services/supabase'
import { colors, radius, spacing } from '../theme'
import { authInputProps } from '../components/authInputProps'

const emailPattern = /.+@.+\..+/

const validatePassword = (value) => {
  if (value.length < 6) return 'Password must be at least 6 characters.'
  const hasLetter = /[A-Za-z]/.test(value)
  const hasDigit = /\d/.test(value)
  if (!hasLetter || !hasDigit) return 'Password must include at least one letter and one number.'
  return null
}

// The recovery link establishes a PKCE session. Only then show the password form.
const ResetPasswordScreen = ({ navigation, recovery = false, onComplete }) => {
  const [email, setEmail] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const handleSendLink = async () => {
    setError('')
    setMessage('')
    if (!emailPattern.test(email.trim())) {
      setError('Enter a valid email address.')
      return
    }
    setLoading(true)
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: 'lockstep://auth/recovery'
      })
      if (resetError) throw resetError
      setMessage('If an account exists, a password reset link has been sent. Open it on this device.')
    } catch (err) {
      setError(err.message || 'Could not send a reset link. Try again.')
    } finally {
      setLoading(false)
    }
  }

  const handleUpdate = async () => {
    setError('')
    const ruleError = validatePassword(newPassword)
    if (ruleError) {
      setError(ruleError)
      return
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }
    setLoading(true)
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password: newPassword })
      if (updateError) throw updateError
      await onComplete()
    } catch (err) {
      setError(err.message || 'Could not update your password. Try again.')
    } finally {
      setLoading(false)
    }
  }

  const handleBack = async () => {
    if (!recovery) return navigation.goBack()
    setLoading(true)
    try {
      await onComplete()
    } catch (err) {
      setError(err.message || 'Could not sign out. Try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <View style={styles.container}>
      <View style={styles.card}>
        <Text style={styles.title}>{recovery ? 'Choose a new password' : 'Reset password'}</Text>
        <Text style={styles.subtitle}>{recovery ? 'Enter and confirm your new password.' : 'We’ll email you a secure password reset link.'}</Text>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {message ? <Text style={styles.success}>{message}</Text> : null}
        {!recovery ? (
          <View style={styles.inputRow}>
            <MaterialCommunityIcons name="email-outline" size={18} color={colors.textSecondary} />
            <TextInput autoCapitalize="none" {...authInputProps('emailAddress', 'email')} keyboardType="email-address"
              placeholder="Email address" placeholderTextColor={colors.textSecondary}
              style={styles.input} value={email} onChangeText={setEmail} />
          </View>
        ) : (
          <>
            <View style={styles.inputRow}>
              <MaterialCommunityIcons name="lock-reset" size={18} color={colors.textSecondary} />
              <TextInput {...authInputProps('newPassword', 'new-password')} autoCapitalize="none" placeholder="New password" placeholderTextColor={colors.textSecondary}
                style={styles.input} value={newPassword} secureTextEntry onChangeText={setNewPassword} />
            </View>
            <View style={styles.inputRow}>
              <MaterialCommunityIcons name="lock-check-outline" size={18} color={colors.textSecondary} />
              <TextInput {...authInputProps('newPassword', 'new-password')} autoCapitalize="none" placeholder="Confirm password" placeholderTextColor={colors.textSecondary}
                style={styles.input} value={confirmPassword} secureTextEntry onChangeText={setConfirmPassword} />
            </View>
            <Text style={styles.helper}>At least 6 characters, including a letter and number.</Text>
          </>
        )}
        <Pressable style={styles.primaryButton} onPress={recovery ? handleUpdate : handleSendLink} disabled={loading}>
          <Text style={styles.primaryText}>{loading ? 'Working…' : recovery ? 'Update Password' : 'Send Reset Link'}</Text>
        </Pressable>
        <Pressable onPress={handleBack} disabled={loading}>
          <Text style={styles.link}>{recovery ? 'Cancel and sign out' : 'Back to sign in'}</Text>
        </Pressable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    justifyContent: 'center',
    padding: spacing.lg
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.md
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    color: colors.textPrimary
  },
  subtitle: {
    fontSize: 14,
    color: colors.textSecondary
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: 10,
    backgroundColor: colors.surfaceAlt
  },
  input: {
    flex: 1,
    color: colors.textPrimary,
    backgroundColor: 'transparent'
  },
  primaryButton: {
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.accent,
    alignItems: 'center'
  },
  primaryText: {
    color: '#0B1220',
    fontWeight: '700'
  },
  helper: {
    fontSize: 12,
    color: colors.textSecondary
  },
  link: {
    fontSize: 12,
    color: colors.highlight,
    textAlign: 'right'
  },
  error: {
    fontSize: 12,
    color: colors.danger
  },
  success: {
    fontSize: 12,
    color: colors.accent
  }
})

export default ResetPasswordScreen
