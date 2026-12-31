import { useState } from 'react'
import { ActivityIndicator, Image, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { StatusBar } from 'expo-status-bar'
import { MaterialCommunityIcons } from '@expo/vector-icons'
import { colors, radius, spacing } from '../theme'

export default function AuthLayout({ children, footer }) {
  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="light" />
      <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          bounces={false}
          showsVerticalScrollIndicator={false}
        >
          <Pressable style={styles.brand} onPress={Keyboard.dismiss} accessible={false}>
            <Image source={require('../../assets/icon.png')} style={styles.logo} />
            <Text style={styles.wordmark}>Lockstep</Text>
          </Pressable>
          <View style={styles.form}>{children}</View>
          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

export function AuthHeading({ title, subtitle }) {
  return <View style={{ gap: 6 }}>
    <Text accessibilityRole="header" style={styles.title}>{title}</Text>
    <Text style={styles.subtitle}>{subtitle}</Text>
  </View>
}

export function AuthField({ label, icon, password = false, inputRef, editable = true, ...props }) {
  const [focused, setFocused] = useState(false)
  const [visible, setVisible] = useState(false)
  return <View style={{ gap: 7 }}>
    <Text style={styles.label}>{label}</Text>
    <View style={[styles.field, focused && styles.focusedField]}>
      <MaterialCommunityIcons name={icon} size={21} color={focused ? colors.accent : colors.textSecondary} />
      <TextInput
        {...props}
        ref={inputRef}
        accessibilityLabel={label}
        editable={editable}
        style={styles.input}
        placeholderTextColor={colors.textSecondary}
        selectionColor={colors.accent}
        secureTextEntry={password && !visible}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      />
      {password ? <Pressable
        accessibilityRole="button"
        accessibilityLabel={visible ? 'Hide ' + label.toLowerCase() : 'Show ' + label.toLowerCase()}
        disabled={!editable}
        onPress={() => setVisible(value => !value)}
        style={styles.eye}
      >
        <MaterialCommunityIcons name={visible ? 'eye-off-outline' : 'eye-outline'} size={22} color={colors.textSecondary} />
      </Pressable> : null}
    </View>
  </View>
}

export function AuthButton({ label, busy = false, busyLabel = 'Working…', onPress, disabled = false }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy || disabled, busy }}
    disabled={busy || disabled} onPress={() => { Keyboard.dismiss(); onPress() }}
    style={({ pressed }) => [styles.button, (busy || disabled || pressed) && { opacity: 0.72 }]}>
    {busy ? <ActivityIndicator size="small" color={colors.background} /> : null}
    <Text style={styles.buttonText}>{busy ? busyLabel : label}</Text>
  </Pressable>
}

export function AuthLink({ children, onPress, disabled }) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={() => { Keyboard.dismiss(); onPress() }}
    style={({ pressed }) => [styles.linkTouch, (pressed || disabled) && { opacity: 0.6 }]}>
    <Text style={styles.link}>{children}</Text>
  </Pressable>
}

export function AuthFeedback({ message, error = false }) {
  if (!message) return null
  return <View style={[styles.feedback, error && { borderColor: colors.danger }]} accessibilityLiveRegion="polite" accessibilityRole={error ? 'alert' : undefined}>
    <MaterialCommunityIcons name={error ? 'alert-circle-outline' : 'check-circle-outline'} color={error ? colors.danger : colors.accent} size={21} />
    <Text style={[styles.feedbackText, error && { color: colors.danger }]}>{message}</Text>
  </View>
}

export function AuthEmailSent({ title = 'Check your inbox', children }) {
  return <View style={styles.emailSent}>
    <View style={styles.emailIcon}><MaterialCommunityIcons name="email-check-outline" size={32} color={colors.accent} /></View>
    <Text accessibilityRole="header" style={styles.title}>{title}</Text>
    {children}
  </View>
}

export const authStyles = StyleSheet.create({
  helper: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
  email: { color: colors.textPrimary, fontWeight: '700' },
  tabs: { flexDirection: 'row', backgroundColor: colors.background, borderRadius: radius.md, padding: 4, gap: 4 },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 44, borderRadius: radius.sm },
  activeTab: { backgroundColor: colors.surfaceAlt, borderWidth: 1, borderColor: colors.accent },
  tabLabel: { color: colors.textSecondary, fontSize: 14, fontWeight: '700' },
  activeTabLabel: { color: colors.accent }
})

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: spacing.lg, gap: spacing.lg },
  brand: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xs },
  logo: { width: 48, height: 48, borderRadius: 13 },
  wordmark: { color: colors.textPrimary, fontSize: 27, fontWeight: '800', letterSpacing: -0.8 },
  form: { width: '100%', maxWidth: 440, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.lg, gap: spacing.md },
  title: { fontSize: 25, fontWeight: '700', color: colors.textPrimary, letterSpacing: -0.5 },
  subtitle: { fontSize: 15, lineHeight: 22, color: colors.textSecondary },
  label: { color: colors.textPrimary, fontSize: 13, fontWeight: '600' },
  field: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.surfaceAlt },
  focusedField: { borderColor: colors.accent },
  input: { flex: 1, minWidth: 0, minHeight: 52, fontSize: 16, color: colors.textPrimary, paddingVertical: 10 },
  eye: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -6 },
  button: { minHeight: 52, borderRadius: radius.md, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: spacing.xs, paddingHorizontal: spacing.sm },
  buttonText: { color: colors.background, fontWeight: '800', fontSize: 16 },
  linkTouch: { minHeight: 44, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 4 },
  link: { color: colors.highlight, fontSize: 14, fontWeight: '600', textAlign: 'center' },
  footer: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.md },
  feedback: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xs, padding: spacing.sm, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.accentSoft, backgroundColor: colors.background },
  feedbackText: { flex: 1, color: colors.textPrimary, lineHeight: 20, fontSize: 14 },
  emailSent: { gap: spacing.sm, alignItems: 'flex-start' },
  emailIcon: { backgroundColor: colors.background, borderRadius: 22, width: 56, height: 56, alignItems: 'center', justifyContent: 'center' }
})
