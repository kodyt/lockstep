import 'expo-dev-client'
import { useEffect, useRef, useState } from 'react'
import { NavigationContainer } from '@react-navigation/native'
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { StatusBar } from 'expo-status-bar'
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { MaterialCommunityIcons } from '@expo/vector-icons'
import * as Linking from 'expo-linking'
import HomeScreen from './src/screens/HomeScreen'
import ProgressScreen from './src/screens/ProgressScreen'
import GroupsScreen from './src/screens/GroupsScreen'
import GroupLeaderboardScreen from './src/screens/GroupLeaderboardScreen'
import GroupSettingsScreen from './src/screens/GroupSettingsScreen'
import GroupInviteScreen from './src/screens/GroupInviteScreen'
import GroupFormScreen from './src/screens/GroupFormScreen'
import ProfileScreen from './src/screens/ProfileScreen'
import OnboardingScreen from './src/screens/OnboardingScreen'
import AuthScreen from './src/screens/AuthScreen'
import ResetPasswordScreen from './src/screens/ResetPasswordScreen'
import { AppContext } from './src/context/AppContext'
import { HealthSyncProvider } from './src/context/HealthSyncContext'
import { ensureUserRecord } from './src/services/api'
import { supabase } from './src/services/supabase'
import { authenticationCallbackError, parseAuthenticationCallback } from './src/services/passwordRecovery'
import { colors, spacing } from './src/theme'
import PrimaryButton from './src/components/PrimaryButton'

const Tab = createBottomTabNavigator()
const Stack = createNativeStackNavigator()
const AuthStack = createNativeStackNavigator()
const GroupsStack = createNativeStackNavigator()
const ONBOARDING_KEY = '@lockstep/onboarding-complete'

const tabIcons = {
  Home: 'home-variant',
  Progress: 'chart-bar',
  Leaderboard: 'trophy-variant-outline',
  Profile: 'account-circle'
}

const LeaderboardNavigator = () => (
  <GroupsStack.Navigator screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
    <GroupsStack.Screen name="GroupDirectory" component={GroupsScreen} />
    <GroupsStack.Screen name="GroupLeaderboard" component={GroupLeaderboardScreen} />
    <GroupsStack.Screen name="GroupInvite" component={GroupInviteScreen} />
    <GroupsStack.Screen name="GroupSettings" component={GroupSettingsScreen} />
    <GroupsStack.Screen name="GroupForm" component={GroupFormScreen} />
  </GroupsStack.Navigator>
)

const AppTabs = () => (
  <Tab.Navigator
    screenOptions={{
      headerShown: false,
      tabBarStyle: {
        backgroundColor: colors.surface,
        borderTopColor: colors.border,
        height: 76,
        paddingTop: 8,
        paddingBottom: 16
      },
      tabBarActiveTintColor: colors.accent,
      tabBarInactiveTintColor: colors.textSecondary,
      tabBarLabelStyle: {
        fontSize: 11,
        fontWeight: '600'
      }
    }}
  >
    <Tab.Screen
      name="Home"
      component={HomeScreen}
      options={{
        tabBarIcon: ({ focused, color }) => (
          <View style={[styles.iconBubble, focused && styles.iconBubbleActive]}>
            <MaterialCommunityIcons name={tabIcons.Home} size={22} color={color} />
          </View>
        )
      }}
    />
    <Tab.Screen
      name="Leaderboard"
      component={LeaderboardNavigator}
      options={{
        tabBarIcon: ({ focused, color }) => (
          <View style={[styles.iconBubble, focused && styles.iconBubbleActive]}>
            <MaterialCommunityIcons name={tabIcons.Leaderboard} size={22} color={color} />
          </View>
        )
      }}
    />
    <Tab.Screen
      name="Progress"
      component={ProgressScreen}
      options={{
        tabBarIcon: ({ focused, color }) => (
          <View style={[styles.iconBubble, focused && styles.iconBubbleActive]}>
            <MaterialCommunityIcons name={tabIcons.Progress} size={22} color={color} />
          </View>
        )
      }}
    />
    <Tab.Screen
      name="Profile"
      component={ProfileScreen}
      options={{
        tabBarIcon: ({ focused, color }) => (
          <View style={[styles.iconBubble, focused && styles.iconBubbleActive]}>
            <MaterialCommunityIcons name={tabIcons.Profile} size={22} color={color} />
          </View>
        )
      }}
    />
  </Tab.Navigator>
)

export default function App() {
  const [session, setSession] = useState(null)
  const [user, setUser] = useState(null)
  const [ready, setReady] = useState(false)
  const [onboarding, setOnboarding] = useState(null)
  const [profileError, setProfileError] = useState('')
  const [profileAttempt, setProfileAttempt] = useState(0)
  const [moderationVersion, setModerationVersion] = useState(0)
  const [linkError, setLinkError] = useState('')
  const [recovering, setRecovering] = useState(false)
  const [linkBusy, setLinkBusy] = useState(false)
  const handledLinks = useRef(new Set())
  const userId = session?.user?.id

  useEffect(() => {
    let active = true
    const { data: authListener } = supabase.auth.onAuthStateChange((event, newSession) => {
      if (!active) return
      if (event === 'PASSWORD_RECOVERY') setRecovering(true)
      if (event === 'SIGNED_OUT') setRecovering(false)
      setSession(newSession)
    })

    // Only accept known PKCE callbacks, not arbitrary tokens passed in URLs.
    const handleUrl = async url => {
      const callback = parseAuthenticationCallback(url)
      if (!callback || handledLinks.current.has(url)) return
      handledLinks.current.add(url)
      setLinkBusy(true)
      setLinkError('')
      try {
        if (callback.errorCode) throw { code: callback.errorCode }
        if (callback.kind === 'recovery') setRecovering(true)
        const { data, error } = await supabase.auth.exchangeCodeForSession(callback.code)
        if (error || !data.session) throw error || new Error('Could not open the link.')
        if (active) setSession(data.session)
      } catch (error) {
        if (active) {
          setRecovering(false)
          setLinkError(authenticationCallbackError(callback.kind, error?.code))
        }
      } finally {
        if (active) setLinkBusy(false)
      }
    }

    const subscription = Linking.addEventListener('url', ({ url }) => handleUrl(url))
    const initialize = async () => {
      try {
        const { data, error } = await supabase.auth.getSession()
        if (error) throw error
        if (active) setSession(data.session)
      } catch {
        if (active) setLinkError('Could not restore your session. Please sign in again.')
      }
      try {
        await handleUrl(await Linking.getInitialURL())
      } catch {
        if (active) setLinkError('Unable to open an authentication link.')
      } finally {
        if (active) setReady(true)
      }
    }
    initialize()

    return () => {
      active = false
      authListener.subscription.unsubscribe()
      subscription.remove()
    }
  }, [])

  useEffect(() => {
    let active = true
    setOnboarding(null)
    if (!userId || recovering) return
    AsyncStorage.getItem(`${ONBOARDING_KEY}:${userId}`)
      .then(value => {
        if (active) setOnboarding({ userId, complete: value === 'true' })
      })
      .catch(() => {
        if (active) setOnboarding({ userId, complete: false })
      })
    return () => { active = false }
  }, [userId, recovering])

  useEffect(() => {
    let active = true
    setUser(null)
    setProfileError('')
    if (!userId || recovering || !ready || linkBusy) return
    ensureUserRecord()
      .then(profile => {
        if (!active) return
        if (profile.id !== userId) throw new Error('Account changed. Please try again.')
        setUser(profile)
      })
      .catch(err => {
        if (active) setProfileError(err.message || 'Could not load your account.')
      })
    return () => { active = false }
  }, [userId, recovering, ready, linkBusy, profileAttempt])

  const finishOnboarding = async () => {
    if (!userId) return
    setOnboarding({ userId, complete: true })
    try {
      await AsyncStorage.setItem(`${ONBOARDING_KEY}:${userId}`, 'true')
    } catch (error) {
      console.warn('Could not persist onboarding state', error)
    }
  }

  const finishRecovery = async () => {
    const { error } = await supabase.auth.signOut()
    if (error) throw error
    setRecovering(false)
    setLinkError('')
  }

  const loadingScreen = (
    <View style={styles.centered}>
      <ActivityIndicator size={36} color={colors.accent} />
    </View>
  )

  if (!ready || linkBusy) return loadingScreen

  if (recovering && session) {
    return <ResetPasswordScreen recovery onComplete={finishRecovery} />
  }

  if (!session) {
    return (
      <NavigationContainer>
        <AuthStack.Navigator screenOptions={{ headerShown: false }}>
          <AuthStack.Screen name="AuthHome">
            {() => <AuthScreen linkError={linkError} />}
          </AuthStack.Screen>
          <AuthStack.Screen name="ResetPassword" component={ResetPasswordScreen} />
        </AuthStack.Navigator>
      </NavigationContainer>
    )
  }

  if (profileError && !user) {
    return (
      <View style={styles.centered}>
        <Text style={styles.errorTitle}>Could not load your account</Text>
        <Text style={styles.errorMessage}>{profileError}</Text>
        <PrimaryButton label="Try again" onPress={() => setProfileAttempt(attempt => attempt + 1)} />
        <PrimaryButton label="Log out" variant="ghost" onPress={async () => {
          const { error } = await supabase.auth.signOut()
          if (error) setProfileError(error.message)
        }} />
      </View>
    )
  }

  if (!user || user.id !== userId || onboarding?.userId !== userId) return loadingScreen
  const hasOnboarded = onboarding.complete

  return (
    <AppContext.Provider value={{
      user, moderationVersion,
      notifyModerationChange: () => setModerationVersion(version => version + 1),
      setUser: updated => setUser(previous => previous?.id === updated?.id ? updated : previous)
    }}>
      <HealthSyncProvider key={user.id} userId={user.id}>
      <StatusBar style="light" />
      <NavigationContainer>
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          {!hasOnboarded ? (
            <Stack.Screen name="Onboarding">
              {() => <OnboardingScreen onFinish={finishOnboarding} />}
            </Stack.Screen>
          ) : (
            <Stack.Screen name="Main" component={AppTabs} />
          )}
        </Stack.Navigator>
      </NavigationContainer>
      </HealthSyncProvider>
    </AppContext.Provider>
  )
}

const styles = StyleSheet.create({
  centered: {
    flex: 1, alignItems: 'center', justifyContent: 'center',
    padding: spacing.lg, gap: spacing.md, backgroundColor: colors.background
  },
  errorTitle: { fontSize: 22, fontWeight: '700', color: colors.textPrimary, textAlign: 'center' },
  errorMessage: { color: colors.textSecondary, textAlign: 'center' },
  iconBubble: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center'
  },
  iconBubbleActive: {
    backgroundColor: 'rgba(108, 246, 178, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(108, 246, 178, 0.45)'
  }
})
