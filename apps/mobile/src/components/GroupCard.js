import { Pressable, StyleSheet, Text, View } from 'react-native'
import { MaterialCommunityIcons } from '@expo/vector-icons'
import { colors, radius, spacing } from '../theme'

const GroupCard = ({ group, onPress }) => (
  <Pressable onPress={onPress} accessibilityRole="button"
    accessibilityLabel={`${group.name}, ${group.memberCount} ${group.memberCount === 1 ? 'member' : 'members'}`}
    style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
    <View style={styles.icon}>
      <MaterialCommunityIcons name="account-group-outline" size={25} color={colors.accent} />
    </View>
    <View style={styles.copy}>
      <Text numberOfLines={2} style={styles.name}>{group.name}</Text>
      <Text style={styles.meta}>{group.memberCount} {group.memberCount === 1 ? 'member' : 'members'}</Text>
    </View>
    <MaterialCommunityIcons name="chevron-right" size={24} color={colors.textSecondary} />
  </Pressable>
)
const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 86,
    backgroundColor: colors.surface, padding: spacing.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border },
  pressed: { backgroundColor: colors.surfaceAlt },
  icon: { width: 50, height: 50, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(108,246,178,0.10)' },
  copy: { flex: 1, gap: 5 },
  name: { fontSize: 17, fontWeight: '700', color: colors.textPrimary },
  meta: { fontSize: 13, color: colors.textSecondary }
})
export default GroupCard
