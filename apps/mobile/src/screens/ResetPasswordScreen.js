import { useRef, useState } from 'react'
import { Keyboard, Text } from 'react-native'
import AuthLayout, { AuthButton, AuthEmailSent, AuthFeedback, AuthField, AuthHeading, AuthLink, authStyles } from '../components/AuthLayout'
import { authInputProps } from '../components/authInputProps'
import { supabase } from '../services/supabase'
import { isValidEmail, validatePassword } from '../services/authValidation'

// The recovery link establishes a PKCE session. Only then show the password form.
export default function ResetPasswordScreen({ navigation, route, recovery = false, onComplete }) {
  const [email, setEmail] = useState(route?.params?.email || '')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [sentTo, setSentTo] = useState('')
  const [error, setError] = useState('')
  const pending = useRef(false)
  const confirmRef = useRef(null)

  const submit = async () => {
    if (pending.current) return
    Keyboard.dismiss()
    setError('')
    const validation = recovery
      ? validatePassword(password) || (password !== confirmPassword && 'Passwords do not match.')
      : !isValidEmail(email) && 'Enter a valid email address.'
    if (validation) return setError(validation)
    pending.current = true
    setLoading(true)
    try {
      if (recovery) {
        const { error: updateError } = await supabase.auth.updateUser({ password })
        if (updateError) throw updateError
        await onComplete()
      } else {
        const address = email.trim()
        const { error: resetError } = await supabase.auth.resetPasswordForEmail(address, { redirectTo: 'lockstep://auth/recovery' })
        if (resetError) throw resetError
        setSentTo(address)
      }
    } catch (err) {
      setError(err.message || (recovery ? 'Could not update your password. Try again.' : 'Could not send a reset link. Try again.'))
    } finally {
      pending.current = false
      setLoading(false)
    }
  }

  const back = async () => {
    if (pending.current) return
    if (!recovery) return navigation.goBack()
    pending.current = true
    setLoading(true)
    setError('')
    try {
      await onComplete()
    } catch (err) {
      setError(err.message || 'Could not sign out. Try again.')
    } finally {
      pending.current = false
      setLoading(false)
    }
  }

  return <AuthLayout>
    {sentTo ? <>
      <AuthEmailSent>
        <Text style={authStyles.helper}>If an account exists for <Text style={authStyles.email}>{sentTo}</Text>, we’ve sent a password reset link. Open it on this iPhone.</Text>
        <Text style={authStyles.helper}>Check your spam or junk folder if it doesn't arrive.</Text>
      </AuthEmailSent>
      <AuthButton label="Back to sign in" onPress={back} />
      <AuthLink onPress={() => setSentTo('')}>Use a different email</AuthLink>
    </> : <>
      <AuthHeading title={recovery ? 'Choose a new password' : 'Reset your password'}
        subtitle={recovery ? 'Choose a new password for your Lockstep account.' : 'Enter the email you used for Lockstep. We’ll send you a secure reset link.'} />
      <AuthFeedback error message={error} />
      {recovery ? <>
        <AuthField label="New password" icon="lock-reset" password {...authInputProps('newPassword', 'new-password')}
          autoCapitalize="none" placeholder="Your new password" value={password} onChangeText={setPassword}
          editable={!loading} returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => confirmRef.current?.focus()} />
        <AuthField label="Confirm password" icon="lock-check-outline" password inputRef={confirmRef}
          {...authInputProps('newPassword', 'new-password')} autoCapitalize="none" placeholder="Enter password again"
          value={confirmPassword} onChangeText={setConfirmPassword} editable={!loading} returnKeyType="go" onSubmitEditing={submit} />
        <Text style={authStyles.helper}>At least 6 characters, including a letter and a number.</Text>
      </> : <AuthField label="Email address" icon="email-outline" {...authInputProps('emailAddress', 'email')}
        autoCapitalize="none" keyboardType="email-address" placeholder="you@example.com" value={email}
        onChangeText={setEmail} editable={!loading} returnKeyType="go" onSubmitEditing={submit} />}
      <AuthButton label={recovery ? 'Update password' : 'Send reset link'} busy={loading}
        busyLabel={recovery ? 'Updating password…' : 'Sending link…'} onPress={submit} />
      <AuthLink disabled={loading} onPress={back}>{recovery ? 'Cancel and sign out' : 'Back to sign in'}</AuthLink>
    </>}
  </AuthLayout>
}
