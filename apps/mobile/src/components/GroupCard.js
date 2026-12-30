import { Pressable, StyleSheet, Text, View } from 'react-native'
import { MaterialCommunityIcons } from '@expo/vector-icons'
import { colors, radius, spacing } from '../theme'

const GroupCard = ({ group, selected, onPress, disabled }) => (
  <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button"
    accessibilityLabel={`${group.name}, ${group.memberCount} ${group.memberCount === 1 ? 'member' : 'members'}, ${group.role}`}
    accessibilityState={{ selected, disabled }} style={({ pressed }) => [styles.card, selected && styles.selected, pressed && styles.pressed]}>
    <View style={[styles.icon, selected && styles.selectedIcon]}>
      <MaterialCommunityIcons name="account-group-outline" size={20} color={selected ? colors.accent : colors.textSecondary} />
    </View>
    <View style={styles.copy}>
      <Text numberOfLines={1} style={styles.name}>{group.name}</Text>
      <Text style={styles.meta}>{group.memberCount ?? '—'} {group.memberCount === 1 ? 'member' : 'members'} · {group.role === 'owner' ? 'Owner' : 'Member'}</Text>
    </View>
    {selected ? <MaterialCommunityIcons name="check-circle" size={20} color={colors.accent} /> : null}
  </Pressable>
)

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 64, width: 226,
    backgroundColor: colors.surfaceAlt, padding: spacing.sm, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border },
  selected: { borderColor: colors.accent, backgroundColor: colors.surface },
  pressed: { opacity: 0.8 },
  icon: { width: 36, height: 36, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card },
  selectedIcon: { backgroundColor: 'rgba(108, 246, 178, 0.12)' },
  copy: { flex: 1, gap: 4 },
  name: { fontSize: 15, fontWeight: '700', color: colors.textPrimary },
  meta: { fontSize: 11, color: colors.textSecondary }
})
export default GroupCard
