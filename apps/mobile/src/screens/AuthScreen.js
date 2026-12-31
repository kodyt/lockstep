import { useRef, useState } from 'react'
import { Keyboard, Linking, Pressable, Text, View } from 'react-native'
import { useNavigation } from '@react-navigation/native'
import AuthLayout, { AuthButton, AuthEmailSent, AuthFeedback, AuthField, AuthHeading, AuthLink, authStyles } from '../components/AuthLayout'
import { authInputProps } from '../components/authInputProps'
import { supabase } from '../services/supabase'
import { privacyPolicyUrl, supportUrl, communityGuidelinesUrl } from '../services/api'
import { isValidEmail, validateName, validatePassword } from '../services/authValidation'

export default function AuthScreen({ linkError = '' }) {
  const navigation = useNavigation()
  const [mode, setMode] = useState('signin')
  const signup = mode === 'signup'
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [sentTo, setSentTo] = useState('')
  const [error, setError] = useState('')
  const [dismissedLinkError, setDismissedLinkError] = useState('')
  const pending = useRef(false)
  const emailRef = useRef(null)
  const passwordRef = useRef(null)
  const confirmRef = useRef(null)

  const changeMode = next => {
    if (pending.current || next === mode && !sentTo) return
    Keyboard.dismiss()
    setMode(next)
    setError('')
    setDismissedLinkError(linkError)
    setSentTo('')
    setPassword('')
    setConfirmPassword('')
  }

  const submit = async () => {
    if (pending.current) return
    Keyboard.dismiss()
    setError('')
    setDismissedLinkError(linkError)
    const address = email.trim()
    const validation = (signup && validateName(name))
      || (!isValidEmail(address) && 'Enter a valid email address.')
      || (signup ? validatePassword(password) : !password && 'Enter your password.')
      || (signup && password !== confirmPassword && 'Passwords do not match.')
    if (validation) return setError(validation)
    pending.current = true
    setLoading(true)
    try {
      if (signup) {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: address,
          password,
          options: { data: { full_name: name.trim() }, emailRedirectTo: 'lockstep://auth/confirm' }
        })
        if (signUpError) throw signUpError
        if (!data.session) {
          setSentTo(address)
          setPassword('')
          setConfirmPassword('')
        }
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email: address, password })
        if (signInError) throw signInError
      }
    } catch (err) {
      setError(err.message || (signup ? 'Could not create your account. Try again.' : 'Sign in failed. Try again.'))
    } finally {
      pending.current = false
      setLoading(false)
    }
  }

  const openLink = (url, label) => Linking.openURL(url).catch(() => setError('Could not open the ' + label + '.'))

  return <AuthLayout footer={<>
    <AuthLink onPress={() => openLink(privacyPolicyUrl(), 'privacy policy')}>Privacy policy</AuthLink>
    <AuthLink onPress={() => openLink(supportUrl(), 'support page')}>Contact support</AuthLink>
    <AuthLink onPress={() => openLink(communityGuidelinesUrl(), 'community guidelines')}>Community guidelines</AuthLink>
  </>}>
    {sentTo ? <>
      <AuthEmailSent>
        <Text style={authStyles.helper}>Look for a Lockstep confirmation email at <Text style={authStyles.email}>{sentTo}</Text>. Open it on this iPhone and tap the confirmation link to finish setting up your account.</Text>
        <Text style={authStyles.helper}>Can't find it? Check your spam or junk folder. If you already have an account, sign in instead.</Text>
      </AuthEmailSent>
      <AuthFeedback message={error} error />
      <AuthButton label="Back to sign in" onPress={() => changeMode('signin')} />
      <AuthLink onPress={() => changeMode('signup')}>Use a different email</AuthLink>
    </> : <>
      <View style={authStyles.tabs} accessibilityRole="tablist">
        {[['signin', 'Sign in'], ['signup', 'Sign up']].map(([value, label]) => <Pressable
          key={value} accessibilityRole="tab" accessibilityState={{ selected: mode === value, disabled: loading }}
          disabled={loading} onPress={() => changeMode(value)}
          style={[authStyles.tab, mode === value && authStyles.activeTab]}>
          <Text style={[authStyles.tabLabel, mode === value && authStyles.activeTabLabel]}>{label}</Text>
        </Pressable>)}
      </View>
      <AuthHeading title={signup ? 'Create your account' : 'Welcome back'}
        subtitle={signup ? 'Start a step challenge with friends.' : 'Sign in to track your steps and compete with friends.'} />
      <AuthFeedback error message={error || (linkError !== dismissedLinkError && linkError)} />
      {signup ? <AuthField label="Display name" icon="account-outline" {...authInputProps('name', 'name')}
        autoCapitalize="words" placeholder="Your name" maxLength={50} value={name} onChangeText={setName}
        editable={!loading} returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => emailRef.current?.focus()} /> : null}
      <AuthField label="Email address" icon="email-outline" inputRef={emailRef} {...authInputProps('username', 'username')}
        autoCapitalize="none" keyboardType="email-address" placeholder="you@example.com" value={email} onChangeText={setEmail}
        editable={!loading} returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => passwordRef.current?.focus()} />
      <AuthField key={mode} label="Password" icon="lock-outline" password inputRef={passwordRef}
        {...authInputProps(signup ? 'newPassword' : 'password', signup ? 'new-password' : 'current-password')}
        autoCapitalize="none" placeholder={signup ? 'Create a password' : 'Your password'} value={password} onChangeText={setPassword}
        editable={!loading} returnKeyType={signup ? 'next' : 'go'} submitBehavior="submit"
        onSubmitEditing={signup ? () => confirmRef.current?.focus() : submit} />
      {signup ? <>
        <AuthField label="Confirm password" icon="lock-check-outline" password inputRef={confirmRef}
          {...authInputProps('newPassword', 'new-password')} autoCapitalize="none" placeholder="Enter password again"
          value={confirmPassword} onChangeText={setConfirmPassword} editable={!loading} returnKeyType="go" onSubmitEditing={submit} />
        <Text style={authStyles.helper}>At least 6 characters, including a letter and a number.</Text>
      </> : <View style={{ alignItems: 'flex-end' }}>
        <AuthLink disabled={loading} onPress={() => navigation.navigate('ResetPassword', { email: email.trim() })}>Forgot password?</AuthLink>
      </View>}
      {signup ? <Text style={authStyles.helper}>By creating an account, you agree to follow Lockstep’s community guidelines.</Text> : null}
      <AuthButton label={signup ? 'Create account' : 'Sign in'} busy={loading}
        busyLabel={signup ? 'Creating account…' : 'Signing in…'} onPress={submit} />
    </>}
  </AuthLayout>
}
