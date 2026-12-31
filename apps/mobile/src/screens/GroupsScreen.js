import { useCallback } from 'react'
import { useFocusEffect } from '@react-navigation/native'
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { MaterialCommunityIcons } from '@expo/vector-icons'
import GroupCard from '../components/GroupCard'
import GroupHeader from '../components/GroupHeader'
import PrimaryButton from '../components/PrimaryButton'
import useGroupQuery from '../hooks/useGroupQuery'
import { useHealthSync } from '../context/HealthSyncContext'
import { useApp } from '../context/AppContext'
import { getGroups } from '../services/api'
import { colors, radius, spacing } from '../theme'

export default function GroupsScreen({ navigation }) {
  const { user, moderationVersion } = useApp()
  const { syncIfDue } = useHealthSync()
  useFocusEffect(useCallback(() => { syncIfDue() }, [syncIfDue]))
  const query = useGroupQuery(() => getGroups(user.id), user.id + ':' + moderationVersion)
  const groups = query.data || []
  const openForm = mode => navigation.navigate('GroupForm', { mode })
  return <View style={styles.container}>
    <GroupHeader title="Leaderboard" subtitle="Your groups" />
    <ScrollView contentContainerStyle={styles.scroll} refreshControl={<RefreshControl refreshing={query.loading} onRefresh={query.refresh} tintColor={colors.accent} />}>
      <View style={styles.actions}>
        <Pressable accessibilityRole="button" onPress={() => openForm('join')} style={styles.action}>
          <MaterialCommunityIcons name="account-plus-outline" size={20} color={colors.accent} />
          <Text style={styles.actionText}>Join group</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => openForm('create')} style={styles.action}>
          <MaterialCommunityIcons name="plus" size={21} color={colors.accent} />
          <Text style={styles.actionText}>Create group</Text>
        </Pressable>
      </View>
      {query.loading ? <ActivityIndicator color={colors.accent} /> : null}
      {query.error ? <><Text style={styles.error}>{query.error}</Text><PrimaryButton label="Try again" variant="ghost" onPress={query.refresh} /></> : null}
      {groups.map(group => <GroupCard key={group.id} group={group} onPress={() => navigation.navigate('GroupLeaderboard', { groupId: group.id })} />)}
      {!query.loading && !query.error && groups.length === 0 ? <View style={styles.empty}>
        <MaterialCommunityIcons name="account-group-outline" color={colors.accent} size={44} />
        <Text style={styles.emptyTitle}>No groups yet</Text>
        <Text style={styles.helper}>Join a group with a friend's code or create your own.</Text>
      </View> : null}
    </ScrollView>
  </View>
}
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scroll: { padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.sm },
  actions: { flexDirection: 'row', gap: spacing.sm, justifyContent: 'flex-end' },
  action: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 44, paddingHorizontal: spacing.sm, gap: 5, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border },
  actionText: { color: colors.accent, fontSize: 13, fontWeight: '700' },
  empty: { padding: spacing.xl, alignItems: 'center', gap: spacing.sm },
  emptyTitle: { color: colors.textPrimary, fontSize: 19, fontWeight: '700' },
  helper: { color: colors.textSecondary, fontSize: 14, textAlign: 'center', lineHeight: 21 },
  error: { color: colors.danger }
})
