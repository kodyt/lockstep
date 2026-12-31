import { MaterialCommunityIcons } from '@expo/vector-icons'
import { StyleSheet, Text, View } from 'react-native'
import { colors, radius, spacing } from '../theme'

export default function ProgressStat({ label, value, icon, tone = colors.accent, note }) {
  return <View style={styles.card}>
    <MaterialCommunityIcons name={icon} size={22} color={tone} />
    <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}>{value}</Text>
    <Text style={styles.label}>{label}</Text>
    {note ? <Text style={styles.note}>{note}</Text> : null}
  </View>
}
const styles = StyleSheet.create({
  card: { flex: 1, minWidth: 0, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: 6 },
  value: { color: colors.textPrimary, fontWeight: '800', fontSize: 25, fontVariant: ['tabular-nums'], letterSpacing: -0.5 },
  label: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  note: { color: colors.textSecondary, fontSize: 11, lineHeight: 16 }
})
