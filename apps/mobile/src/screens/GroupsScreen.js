import { useCallback, useEffect, useRef, useState } from 'react'
import { useIsFocused } from '@react-navigation/native'
import { ActivityIndicator, Alert, AppState, Keyboard, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native'
import { MaterialCommunityIcons } from '@expo/vector-icons'
import GroupCard from '../components/GroupCard'
import LeaderboardRow from '../components/LeaderboardRow'
import PrimaryButton from '../components/PrimaryButton'
import ScreenHeader from '../components/ScreenHeader'
import { useApp } from '../context/AppContext'
import { useHealthSync } from '../context/HealthSyncContext'
import { createGroup, getGroups, getLeaderboard, joinGroup, leaveGroup, rotateGroupInvite } from '../services/api'
import { colors, radius, spacing } from '../theme'

const dateLabel = date => {
  // Parse as a local calendar label instead of a UTC timestamp to avoid
  // displaying the previous day for users west of UTC.
  const parts = date.split('-').map(Number)
  return new Date(parts[0], parts[1] - 1, parts[2]).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

const normalizeInvite = raw => {
  const text = raw.trim()
  // Support pasting the whole native Share message as well as the code itself.
  const shared = /(?:^|\s)Invite code:\s*([a-z0-9-]{1,100})\s*$/i.exec(text)
  return (shared?.[1] || text).trim()
}

const GroupsScreen = () => {
  const { user } = useApp()
  const health = useHealthSync()
  const focused = useIsFocused()
  const [groups, setGroups] = useState([])
  const [selectedGroupId, setSelectedGroupId] = useState(null)
  const [leaderboard, setLeaderboard] = useState(null)
  const [scope, setScope] = useState('daily')
  const [groupError, setGroupError] = useState('')
  const [leaderboardError, setLeaderboardError] = useState('')
  const [loadingGroups, setLoadingGroups] = useState(true)
  const [loadingBoard, setLoadingBoard] = useState(false)
  const [pullRefreshing, setPullRefreshing] = useState(false)
  const [revision, setRevision] = useState(0)
  const [form, setForm] = useState(null)
  const [input, setInput] = useState('')
  const [formError, setFormError] = useState('')
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState('')
  const [busy, setBusy] = useState(false)
  const actionInFlight = useRef(false)
  const mounted = useRef(true)
  const scrollRef = useRef(null)
  const selected = groups.find(group => group.id === selectedGroupId)
  const board = leaderboard?.groupId === selectedGroupId && leaderboard.scope === scope ? leaderboard : null

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const refresh = useCallback(() => {
    setLoadingGroups(true)
    setRevision(value => value + 1)
  }, [])
  useEffect(() => {
    if (!loadingGroups && !loadingBoard) setPullRefreshing(false)
  }, [loadingGroups, loadingBoard])

  // Reload on tab focus, foreground, pull-to-refresh and mutations. Cancel
  // obsolete UI updates when switching tabs, groups, or accounts.
  useEffect(() => {
    if (!focused) return
    let active = true
    setLoadingGroups(true)
    setGroupError('')
    setLeaderboard(null)
    getGroups(user.id).then(data => {
      if (!active) return
      setGroups(data)
      setSelectedGroupId(previous => data.some(group => group.id === previous) ? previous : data[0]?.id || null)
    }).catch(error => {
      if (!active) return
      setGroups([])
      setSelectedGroupId(null)
      setGroupError(error.message || 'Could not load your groups.')
    }).finally(() => { if (active) setLoadingGroups(false) })
    return () => { active = false }
  }, [focused, revision, user.id])

  useEffect(() => {
    if (!focused) return
    let previous = AppState.currentState
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active' && previous !== 'active') refresh()
      previous = state
    })
    return () => subscription.remove()
  }, [focused, refresh])

  useEffect(() => {
    let active = true
    setLeaderboard(null)
    setLeaderboardError('')
    if (!focused || loadingGroups || !selectedGroupId) {
      setLoadingBoard(false)
      return
    }
    setLoadingBoard(true)
    getLeaderboard(scope, selectedGroupId, user.id).then(data => {
      if (active) setLeaderboard(data)
    }).catch(error => {
      if (active) setLeaderboardError(error.message || 'Could not load leaderboard.')
    }).finally(() => { if (active) setLoadingBoard(false) })
    return () => { active = false }
  }, [focused, loadingGroups, selectedGroupId, scope, revision, health.lastSyncedAt, user.id])

  const openForm = mode => {
    setForm(mode)
    setInput('')
    setFormError('')
    setNotice('')
    setActionError('')
    scrollRef.current?.scrollTo({ y: 0, animated: true })
  }
  const closeForm = () => {
    Keyboard.dismiss()
    setForm(null)
    setInput('')
    setFormError('')
  }
  const perform = async (action, onError) => {
    if (actionInFlight.current) return
    actionInFlight.current = true
    setBusy(true)
    setActionError('')
    try { await action() }
    catch (error) { if (mounted.current) onError(error?.message || 'Something went wrong. Please try again.') }
    finally {
      actionInFlight.current = false
      if (mounted.current) setBusy(false)
    }
  }
  const submit = () => {
    setFormError('')
    const value = form === 'create' ? input.trim() : normalizeInvite(input)
    if (form === 'create' && (!value || value.length > 50)) return setFormError('Enter a group name of 1–50 characters.')
    if (form === 'join' && (!value || value.length > 100 || /\s/.test(value))) return setFormError('Paste a valid invitation code.')
    perform(async () => {
      const result = form === 'create' ? await createGroup(value, user.id) : await joinGroup(value, user.id)
      if (!mounted.current) return
      setSelectedGroupId(form === 'create' ? result.id : result.groupId)
      setNotice(form === 'create' ? 'Group created. Share your invitation to bring friends in.' : result.joined ? 'You joined the group.' : 'You are already a member of this group.')
      closeForm()
      refresh()
    }, setFormError)
  }
  const shareInvite = async () => {
    if (!selected?.inviteCode) return
    try {
      await Share.share({ message: `Join my Lockstep group: ${selected.name}\n\nOpen Lockstep, choose Join group and enter this code.\nInvite code: ${selected.inviteCode}` })
    } catch { setActionError('Could not open the share sheet. You can copy the invitation code below.') }
  }
  const confirmLeave = () => {
    if (!selected || busy) return
    const group = selected
    Alert.alert('Leave group?', group.role === 'owner'
      ? `Leave ${group.name}? If other members remain, ownership passes to the longest-standing member and the invitation changes. Otherwise, the empty group is deleted. Your personal steps are kept.`
      : `Leave ${group.name}? You will no longer have access to its leaderboard. Your personal steps are kept.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Leave group', style: 'destructive', onPress: () => {
        setNotice('')
        perform(async () => {
          const result = await leaveGroup(group.id, user.id)
          if (!mounted.current) return
          setGroups(previous => previous.filter(item => item.id !== group.id))
          setSelectedGroupId(previous => previous === group.id ? null : previous)
          setNotice(result.groupDeleted ? 'You left and the empty group was removed.' : result.ownershipTransferred ? 'You left and ownership was transferred.' : 'You left the group.')
          refresh()
        }, setActionError)
      } }
    ])
  }
  const confirmRotate = () => {
    const group = selected
    if (!group?.inviteCode || busy) return
    Alert.alert('Change invitation code?', 'Old invitations will stop working. Current members will stay in the group.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Change code', onPress: () => {
        perform(async () => {
          const result = await rotateGroupInvite(group.id, user.id)
          if (!mounted.current) return
          setGroups(previous => previous.map(item => item.id === group.id ? { ...item, inviteCode: result.inviteCode } : item))
          setNotice('Invitation changed. Share the new code.')
          refresh()
        }, setActionError)
      } }
    ])
  }

  return (
    <View style={styles.container}>
      <ScreenHeader title="Leaderboard" subtitle="Compare steps with your groups" />
      <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView ref={scrollRef} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={pullRefreshing} onRefresh={() => { setPullRefreshing(true); refresh() }} tintColor={colors.accent} />}>
          <View style={styles.section}>
            <View style={styles.headingRow}>
              <Text style={styles.heading}>Your groups</Text>
              {groups.length ? <Text style={styles.helper}>{groups.length} {groups.length === 1 ? 'group' : 'groups'}</Text> : null}
            </View>
            {groups.length ? <ScrollView horizontal showsHorizontalScrollIndicator={groups.length > 1} accessibilityLabel="Choose a group"
              contentContainerStyle={styles.groupStrip} keyboardShouldPersistTaps="handled">
              {groups.map(group => <GroupCard key={group.id} group={group} selected={group.id === selectedGroupId}
                disabled={busy || loadingGroups} onPress={() => { setSelectedGroupId(group.id); setNotice(''); setActionError('') }} />)}
            </ScrollView> : null}
            {loadingGroups && !groups.length ? <ActivityIndicator color={colors.accent} /> : null}
            {groupError ? <View style={styles.card}><Text style={styles.error}>{groupError}</Text><PrimaryButton label="Retry groups" variant="ghost" onPress={refresh} /></View> : null}
            {!loadingGroups && !groupError && !groups.length && !form ? <View style={styles.empty}>
              <View style={styles.emptyIcon}><MaterialCommunityIcons name="account-group-outline" size={36} color={colors.accent} /></View>
              <Text style={styles.emptyTitle}>Walk together</Text>
              <Text style={styles.emptyText}>Create a private group for friends, or join one with an invitation code.</Text>
            </View> : null}
            <View style={styles.actions}>
              <View style={styles.flex}><PrimaryButton label="Create group" onPress={() => openForm('create')} disabled={busy || loadingGroups || Boolean(groupError)} /></View>
              <View style={styles.flex}><PrimaryButton label="Join group" variant="ghost" onPress={() => openForm('join')} disabled={busy || loadingGroups || Boolean(groupError)} /></View>
            </View>
            {form ? <View style={styles.card}>
              <Text style={styles.heading}>{form === 'create' ? 'Create a private group' : 'Join a private group'}</Text>
              <Text style={styles.helper}>{form === 'create' ? 'You will receive an invitation code to share.' : 'Enter an invitation from the group owner. Members will be able to see your daily and weekly step totals.'}</Text>
              <Text style={styles.fieldLabel}>{form === 'create' ? 'Group name' : 'Invitation code'}</Text>
              <TextInput key={form} style={styles.input} value={input} onChangeText={setInput} editable={!busy}
                accessibilityLabel={form === 'create' ? 'Group name' : 'Invitation code'}
                placeholder={form === 'create' ? 'e.g. Weekend walkers' : 'Paste invitation code'} placeholderTextColor={colors.textSecondary}
                maxLength={form === 'create' ? 50 : 500} autoCorrect={false} spellCheck={false} keyboardAppearance="dark"
                autoCapitalize={form === 'create' ? 'sentences' : 'none'} autoComplete="off" textContentType="none" returnKeyType="done" onSubmitEditing={submit} />
              {formError ? <Text style={styles.error}>{formError}</Text> : null}
              <PrimaryButton label={busy ? 'Working…' : form === 'create' ? 'Create' : 'Join'} disabled={busy || !input.trim()} onPress={submit} />
              <PrimaryButton label="Cancel" variant="ghost" disabled={busy} onPress={closeForm} />
            </View> : null}
            {notice ? <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text> : null}
            {actionError ? <Text accessibilityLiveRegion="polite" style={styles.error}>{actionError}</Text> : null}
          </View>

          {selected ? <>
            <View style={styles.card}>
              <View style={styles.headingRow}>
                <View style={styles.overflow}><Text numberOfLines={2} style={styles.groupName}>{selected.name}</Text>
                  <Text style={styles.helper}>{selected.memberCount} {selected.memberCount === 1 ? 'member' : 'members'}</Text></View>
                <Pressable accessibilityRole="button" accessibilityLabel="Refresh leaderboard" onPress={refresh} disabled={busy} style={styles.refreshButton}>
                  <MaterialCommunityIcons name="refresh" size={22} color={colors.textSecondary} />
                </Pressable>
              </View>
              {selected.inviteCode ? <PrimaryButton label="Share invitation" onPress={shareInvite} disabled={busy || loadingGroups} /> : null}
              <View style={styles.segment} accessibilityRole="tablist">
                {[['daily', 'Today'], ['weekly', 'Last 7 days']].map(([value, label]) => <Pressable key={value} accessibilityRole="tab"
                  accessibilityState={{ selected: scope === value }} onPress={() => setScope(value)} style={[styles.segmentItem, scope === value && styles.activeSegment]}>
                  <Text style={[styles.segmentText, scope === value && styles.activeSegmentText]}>{label}</Text>
                </Pressable>)}
              </View>
              {board ? <View style={styles.boardMeta}>
                <Text style={styles.helper}>{board.startDate === board.endDate ? dateLabel(board.endDate) : `${dateLabel(board.startDate)} – ${dateLabel(board.endDate)}`}</Text>
                <Text style={styles.helper}>Updated {new Date(board.fetchedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</Text>
              </View> : null}
              {loadingBoard || loadingGroups ? <ActivityIndicator color={colors.accent} style={styles.loading} /> : null}
              {leaderboardError ? <><Text style={styles.error}>{leaderboardError}</Text><PrimaryButton label="Retry leaderboard" variant="ghost" onPress={refresh} /></> : null}
              {board?.entries.map(entry => <LeaderboardRow key={entry.userId} rank={entry.rank} name={entry.name} steps={entry.steps}
                role={entry.role} daysSynced={entry.daysSynced} weekly={scope === 'weekly'} highlight={entry.userId === user.id} />)}
              {board && !board.entries.some(entry => entry.steps !== null) ? <Text style={styles.helper}>No one has synced steps for this period yet.</Text> : null}
              {health.connected ? <PrimaryButton label={health.busy ? 'Syncing…' : 'Sync my steps'} variant="ghost" disabled={health.busy || busy}
                onPress={async () => { await health.sync(); refresh() }} /> : null}
              {health.message ? <Text style={styles.helper}>{health.message}</Text> : null}
            </View>

            <View style={styles.card}>
              <Text style={styles.heading}>Group settings</Text>
              {selected.inviteCode ? <>
                <Text style={styles.fieldLabel}>Invitation code</Text>
                <Text selectable style={styles.code}>{selected.inviteCode}</Text>
                <PrimaryButton label="Change invitation code" variant="ghost" onPress={confirmRotate} disabled={busy || loadingGroups} />
              </> : null}
              <Pressable onPress={confirmLeave} disabled={busy || loadingGroups} accessibilityRole="button" style={styles.leaveButton}>
                <Text style={styles.leaveText}>Leave group</Text>
              </Pressable>
            </View>
          </> : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scroll: { padding: spacing.lg, paddingBottom: spacing.xl, gap: spacing.lg },
  section: { gap: spacing.sm },
  headingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  heading: { fontSize: 17, fontWeight: '700', color: colors.textPrimary },
  groupName: { fontSize: 22, fontWeight: '700', color: colors.textPrimary },
  overflow: { flex: 1, gap: 4 },
  groupStrip: { gap: spacing.xs, paddingBottom: 4 },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, borderWidth: 1, borderColor: colors.border, gap: spacing.sm },
  empty: { alignItems: 'center', padding: spacing.lg, gap: spacing.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, borderRadius: radius.lg },
  emptyIcon: { width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(108, 246, 178, 0.12)', alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { fontSize: 20, fontWeight: '700', color: colors.textPrimary },
  emptyText: { fontSize: 14, color: colors.textSecondary, textAlign: 'center', lineHeight: 21 },
  actions: { flexDirection: 'row', gap: spacing.xs },
  flex: { flex: 1 },
  helper: { fontSize: 12, color: colors.textSecondary, lineHeight: 17 },
  fieldLabel: { fontSize: 13, fontWeight: '600', color: colors.textPrimary },
  input: { backgroundColor: colors.surfaceAlt, color: colors.textPrimary, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing.sm, fontSize: 16 },
  error: { color: colors.danger, fontSize: 13, lineHeight: 19 },
  notice: { color: colors.accent, fontSize: 13, lineHeight: 19 },
  refreshButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceAlt, borderRadius: radius.md },
  segment: { flexDirection: 'row', backgroundColor: colors.background, borderRadius: radius.md, padding: 4, gap: 4 },
  segmentItem: { flex: 1, paddingVertical: 11, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm },
  activeSegment: { backgroundColor: colors.accent },
  segmentText: { color: colors.textSecondary, fontSize: 14, fontWeight: '600' },
  activeSegmentText: { color: colors.background },
  boardMeta: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  loading: { padding: spacing.md },
  code: { backgroundColor: colors.surfaceAlt, borderRadius: radius.sm, padding: spacing.sm, color: colors.textPrimary, fontSize: 13, fontVariant: ['tabular-nums'] },
  leaveButton: { minHeight: 44, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: radius.md },
  leaveText: { color: colors.danger, fontSize: 14, fontWeight: '600' }
})
export default GroupsScreen
