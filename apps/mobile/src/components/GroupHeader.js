import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { MaterialCommunityIcons } from '@expo/vector-icons'
import { colors, radius, spacing } from '../theme'

export const GroupIconButton = ({ icon, label, onPress, disabled }) => (
  <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }}
    disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.button, (pressed || disabled) && { opacity: 0.5 }]}>
    <MaterialCommunityIcons name={icon} size={23} color={colors.textPrimary} />
  </Pressable>
)

export default function GroupHeader({ title, subtitle, onBack, children }) {
  const { top } = useSafeAreaInsets()
  return <View style={[styles.header, { paddingTop: top + spacing.md }]}>
    <View style={styles.row}>
      {onBack ? <GroupIconButton icon="chevron-left" label="Go back" onPress={onBack} /> : null}
      <View style={styles.copy}>
        <Text accessibilityRole="header" style={[styles.title, onBack && styles.detailTitle]} numberOfLines={2}>{title}</Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      {children}
    </View>
  </View>
}
const styles = StyleSheet.create({
  header: { backgroundColor: colors.background, paddingHorizontal: spacing.md, paddingBottom: spacing.md, borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', gap: spacing.xs, alignItems: 'center' },
  copy: { flex: 1, gap: 4 },
  title: { fontSize: 29, fontWeight: '800', color: colors.textPrimary },
  detailTitle: { fontSize: 21 },
  subtitle: { color: colors.textSecondary, fontSize: 13 },
  button: { height: 44, width: 44, borderRadius: radius.md, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }
})
