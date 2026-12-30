import { useCallback, useEffect, useState } from 'react'
import { useFocusEffect } from '@react-navigation/native'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import GroupCard from '../components/GroupCard'
import LeaderboardRow from '../components/LeaderboardRow'
import PrimaryButton from '../components/PrimaryButton'
import ScreenHeader from '../components/ScreenHeader'
import { useApp } from '../context/AppContext'
import { getGroups, getLeaderboard } from '../services/api'
import { colors, radius, spacing } from '../theme'

const GroupsScreen = () => {
  const { user } = useApp()
  const [groups, setGroups] = useState([])
  const [selectedGroupId, setSelectedGroupId] = useState(null)
  const [leaderboard, setLeaderboard] = useState(null)
  const [scope, setScope] = useState('daily')
  const [groupError, setGroupError] = useState('')
  const [leaderboardError, setLeaderboardError] = useState('')
  const [loadingGroups, setLoadingGroups] = useState(true)
  const [attempt, setAttempt] = useState(0)

  useFocusEffect(useCallback(() => {
    let active = true
    setLoadingGroups(true)
    setGroupError('')
    getGroups().then(data => {
      if (!active) return
      setGroups(data)
      setSelectedGroupId(previous => data.some(group => group.id === previous) ? previous : data[0]?.id || null)
    }).catch(err => {
      if (!active) return
      setGroups([])
      setSelectedGroupId(null)
      setGroupError(err.message || 'Could not load your groups.')
    }).finally(() => { if (active) setLoadingGroups(false) })
    return () => { active = false }
  }, [user?.id, attempt]))

  useEffect(() => {
    let active = true
    setLeaderboard(null)
    setLeaderboardError('')
    if (!selectedGroupId || loadingGroups) return
    getLeaderboard(scope, selectedGroupId)
      .then(data => { if (active) setLeaderboard(data) })
      .catch(err => { if (active) setLeaderboardError(err.message || 'Could not load leaderboard.') })
    return () => { active = false }
  }, [selectedGroupId, scope, loadingGroups, attempt])

  return (
    <View style={styles.container}>
      <ScreenHeader title="Leaderboard" subtitle="Move together and unlock together" />
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.card}>
          <Text style={styles.label}>Your groups</Text>
          <View style={styles.list}>
            {groups.map(group => (
              <Pressable key={group.id}
                accessibilityRole="button"
                accessibilityState={{ selected: group.id === selectedGroupId }}
                onPress={() => setSelectedGroupId(group.id)}
                style={[styles.groupChoice, group.id === selectedGroupId && styles.selectedGroup]}>
              <GroupCard
                name={group.name}
                goalSteps={group.goalSteps}
                mode={group.mode}
                role={group.role}
                optOut={group.optOutOfUnlock}
              />
              </Pressable>
            ))}
          </View>
          {loadingGroups ? <Text style={styles.helper}>Loading groups…</Text> : null}
          {groupError ? <Text style={styles.helper}>{groupError}</Text> : null}
          {!loadingGroups && !groupError && !groups.length ? (
            <Text style={styles.helper}>No groups yet. Group creation and joining are not available in this build yet.</Text>
          ) : null}
          {groupError ? <PrimaryButton label="Retry" onPress={() => setAttempt(value => value + 1)} /> : null}
        </View>

        <View style={styles.card}>
          <Text style={styles.label}>Leaderboard</Text>
          <View style={styles.inlineButtons}>
            <PrimaryButton label="Daily" variant={scope === 'daily' ? 'primary' : 'ghost'} onPress={() => setScope('daily')} />
            <PrimaryButton label="Weekly" variant={scope === 'weekly' ? 'primary' : 'ghost'} onPress={() => setScope('weekly')} />
          </View>
          <View style={styles.leaderboard}>
            {leaderboardError ? <Text style={styles.helper}>{leaderboardError}</Text> : null}
            {leaderboardError ? <PrimaryButton label="Retry" onPress={() => setAttempt(value => value + 1)} /> : null}
            {!selectedGroupId ? <Text style={styles.helper}>Select a group to see its leaderboard.</Text> : null}
            {selectedGroupId && !leaderboard && !leaderboardError ? <Text style={styles.helper}>Loading leaderboard…</Text> : null}
            {((leaderboard?.groupId === selectedGroupId && leaderboard?.scope === scope ? leaderboard.entries : []) || []).map((entry, index) => (
              <LeaderboardRow
                key={entry.userId}
                rank={index + 1}
                name={entry.name}
                steps={entry.steps}
                highlight={entry.userId === user?.id}
              />
            ))}
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.label}>Group challenges</Text>
          <Text style={styles.helper}>Schedule time-bound challenges and earn tiered rewards. Coming next.</Text>
        </View>
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  groupChoice: { borderWidth: 1, borderColor: 'transparent', borderRadius: radius.md },
  selectedGroup: { borderColor: colors.accent },
  container: {
    flex: 1,
    backgroundColor: colors.background
  },
  scroll: {
    padding: spacing.lg,
    gap: spacing.lg
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm
  },
  label: {
    fontSize: 12,
    textTransform: 'uppercase',
    letterSpacing: 1,
    color: colors.textSecondary
  },
  list: {
    gap: spacing.sm
  },
  inlineButtons: {
    flexDirection: 'row',
    gap: spacing.sm
  },
  leaderboard: {
    marginTop: spacing.sm
  },
  helper: {
    fontSize: 12,
    color: colors.textSecondary
  }
})

export default GroupsScreen
