import { useEffect, useRef, useState } from 'react'
import { Keyboard, Text } from 'react-native'
import AuthLayout, { AuthButton, AuthEmailSent, AuthFeedback, AuthField, AuthHeading, AuthLink, authStyles } from '../components/AuthLayout'
import { authInputProps } from '../components/authInputProps'
import { supabase } from '../services/supabase'
import { isValidEmail, validatePassword } from '../services/authValidation'
import { isValidRecoveryCode, recoveryErrorMessage, RECOVERY_RESEND_MS, requestPasswordRecovery, verifyPasswordRecovery } from '../services/passwordRecovery'

// A verified recovery code (or legacy PKCE link) establishes the recovery
// session. App.js then shows the password form instead of the signed-in UI.
export default function ResetPasswordScreen({ navigation, route, recovery = false, onComplete }) {
  const [email, setEmail] = useState(route?.params?.email || '')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [operation, setOperation] = useState(null)
  const loading = operation !== null
  const [sentTo, setSentTo] = useState('')
  const [error, setError] = useState('')
  const [code, setCode] = useState('')
  const [resendAt, setResendAt] = useState(0)
  const [secondsLeft, setSecondsLeft] = useState(0)
  const pending = useRef(false)
  const confirmRef = useRef(null)

  useEffect(() => {
    if (!resendAt) return
    const tick = () => setSecondsLeft(Math.max(0, Math.ceil((resendAt - Date.now()) / 1000)))
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [resendAt])

  const send = async (address = email, resend = false) => {
    if (pending.current || (resend && Date.now() < resendAt)) return
    Keyboard.dismiss()
    setError('')
    if (!isValidEmail(address)) return setError('Enter a valid email address.')
    pending.current = true
    setOperation('send')
    try {
      const trimmed = address.trim()
      await requestPasswordRecovery(supabase.auth, trimmed)
      setSentTo(trimmed)
      setCode('')
      setSecondsLeft(RECOVERY_RESEND_MS / 1000)
      setResendAt(Date.now() + RECOVERY_RESEND_MS)
    } catch (err) {
      setError(recoveryErrorMessage(err, 'send'))
    } finally {
      pending.current = false
      setOperation(null)
    }
  }

  const verify = async () => {
    if (pending.current) return
    Keyboard.dismiss()
    setError('')
    if (!isValidRecoveryCode(code)) return setError('Enter the six-digit code from your latest email.')
    pending.current = true
    setOperation('verify')
    try {
      await verifyPasswordRecovery(supabase.auth, sentTo, code)
      setCode('')
    } catch (err) {
      setError(recoveryErrorMessage(err, 'verify'))
    } finally {
      pending.current = false
      setOperation(null)
    }
  }

  const submit = async () => {
    if (!recovery) return send()
    if (pending.current) return
    Keyboard.dismiss()
    setError('')
    const validation = validatePassword(password) || (password !== confirmPassword && 'Passwords do not match.')
    if (validation) return setError(validation)
    pending.current = true
    setOperation('update')
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password })
      if (updateError) throw updateError
      await onComplete()
    } catch (err) {
      setError(err.message || recoveryErrorMessage(err, 'update'))
    } finally {
      pending.current = false
      setOperation(null)
    }
  }

  const back = async () => {
    if (pending.current) return
    if (!recovery) return navigation.goBack()
    pending.current = true
    setOperation('cancel')
    setError('')
    try {
      await onComplete()
    } catch (err) {
      setError(err.message || 'Could not sign out. Try again.')
    } finally {
      pending.current = false
      setOperation(null)
    }
  }

  const changeEmail = () => {
    if (pending.current) return
    setSentTo('')
    setCode('')
    setError('')
  }

  return <AuthLayout>
    {sentTo ? <>
      <AuthEmailSent>
        <Text style={authStyles.helper}>If an account exists for <Text style={authStyles.email}>{sentTo}</Text>, we’ve sent a password recovery email. Enter the six-digit code below. If your email contains a reset link instead, open it on this iPhone.</Text>
        <Text style={authStyles.helper}>Check your spam or junk folder if it doesn't arrive.</Text>
      </AuthEmailSent>
      <AuthFeedback message={error} error />
      <AuthField label="Verification code" icon="shield-key-outline" {...authInputProps('oneTimeCode', 'one-time-code')}
        autoCapitalize="none" keyboardType="number-pad" placeholder="000000" value={code}
        onChangeText={setCode} maxLength={24} editable={!loading}
        returnKeyType="go" onSubmitEditing={verify} />
      <AuthButton label="Verify code" busy={operation === 'verify'} disabled={loading || !isValidRecoveryCode(code)}
        busyLabel="Verifying…" onPress={verify} />
      <AuthLink disabled={loading || secondsLeft > 0} onPress={() => send(sentTo, true)}>
        {operation === 'send' ? 'Sending…' : secondsLeft > 0 ? 'Resend email in ' + secondsLeft + 's' : 'Resend recovery email'}
      </AuthLink>
      <AuthLink disabled={loading} onPress={changeEmail}>Use a different email</AuthLink>
      <AuthLink disabled={loading} onPress={back}>Back to sign in</AuthLink>
    </> : <>
      <AuthHeading title={recovery ? 'Choose a new password' : 'Reset your password'}
        subtitle={recovery ? 'Choose a new password for your Lockstep account.' : 'Enter the email you used for Lockstep. We’ll send you a secure recovery email.'} />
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
      <AuthButton label={recovery ? 'Update password' : 'Send recovery email'} busy={operation === 'send' || operation === 'update'} disabled={loading}
        busyLabel={recovery ? 'Updating password…' : 'Sending email…'} onPress={submit} />
      <AuthLink disabled={loading} onPress={back}>{recovery ? 'Cancel and sign out' : 'Back to sign in'}</AuthLink>
    </>}
  </AuthLayout>
}
