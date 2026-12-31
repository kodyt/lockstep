import { StyleSheet, Text, View } from 'react-native'
import { MaterialCommunityIcons } from '@expo/vector-icons'
import GroupHeader from '../components/GroupHeader'
import { colors, radius, spacing } from '../theme'

export default function AppsComingSoonScreen() {
  return <View style={styles.container}>
    <GroupHeader title="Apps" />
    <View style={styles.center}>
      <View style={styles.icon}><MaterialCommunityIcons name="view-grid-outline" color={colors.accent} size={40} /></View>
      <Text style={styles.title}>Coming soon</Text>
      <Text style={styles.copy}>App blocking and step-based unlocks are planned for a future update.</Text>
    </View>
  </View>
}
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.md },
  icon: { backgroundColor: colors.surfaceAlt, width: 86, height: 86, borderRadius: radius.xl, justifyContent: 'center', alignItems: 'center' },
  title: { fontSize: 26, color: colors.textPrimary, fontWeight: '800' },
  copy: { fontSize: 15, lineHeight: 23, color: colors.textSecondary, textAlign: 'center', maxWidth: 300 }
})
