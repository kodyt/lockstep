import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { requestHealthAuthorization, syncHealthSteps } from '../services/healthkit'
import { HEALTH_SYNC_INTERVAL_MS, shouldAutoSync } from '../services/healthSyncSchedule'

const HealthSyncContext = createContext(null)
export const useHealthSync = () => useContext(HealthSyncContext)

// Mount one provider per authenticated account. Pairing is local and explicit:
// a different account never inherits this account's consent to upload steps.
export function HealthSyncProvider({ userId, children }) {
  const key = `@lockstep/health-sync:${userId}`
  const active = useRef(true)
  const inFlight = useRef(null)
  const disconnecting = useRef(false)
  const connectedRef = useRef(null)
  const lastAttemptAt = useRef(null)
  const [connected, setConnected] = useState(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const [lastSyncedAt, setLastSyncedAt] = useState(null)
  const [message, setMessage] = useState('')

  useEffect(() => {
    active.current = true
    Promise.all([AsyncStorage.getItem(key), AsyncStorage.getItem(`${key}:last-sync`).catch(() => null)]).then(([value, last]) => {
      if (active.current) {
        connectedRef.current = value === 'true'
        setConnected(connectedRef.current)
        if (value === 'true' && last && Number.isFinite(Date.parse(last))) setLastSyncedAt(last)
      }
    }).catch(() => {
      if (active.current) {
        connectedRef.current = false
        setConnected(false)
      }
    })
    return () => { active.current = false }
  }, [key])

  const run = useCallback((connect = false) => {
    if (!active.current || disconnecting.current) return Promise.resolve(null)
    if (inFlight.current) return inFlight.current
    if (connect ? connectedRef.current !== false : connectedRef.current !== true) return Promise.resolve(null)
    lastAttemptAt.current = Date.now()
    setBusy(true)
    setMessage('')
    // Share one promise so a leaderboard refresh can wait for an ongoing upload.
    const operation = Promise.resolve().then(async () => {
      try {
        if (connect) {
          await requestHealthAuthorization()
          if (!active.current) return null
          await AsyncStorage.setItem(key, 'true')
          if (!active.current) return null
          connectedRef.current = true
          setConnected(true)
        }
        if (!active.current) return null
        const next = await syncHealthSteps(userId, () => active.current)
        if (!active.current) return null
        setResult(next)
        if (next.syncedAt) {
          setLastSyncedAt(next.syncedAt)
          // A local cache failure must not misreport a successful server upload.
          await AsyncStorage.setItem(`${key}:last-sync`, next.syncedAt).catch(() => {})
          if (active.current) setMessage(next.todaySteps === null ? 'History synced. No step data available for today.' : '')
        } else {
          setMessage('No Apple Health step data available. Check Health permissions or try on your iPhone. Previously synced totals are unchanged.')
        }
        return next
      } catch (error) {
        if (active.current) setMessage(error?.message || 'Unable to synchronize Apple Health.')
        return null
      } finally {
        inFlight.current = null
        if (active.current) setBusy(false)
      }
    })
    inFlight.current = operation
    return operation
  }, [key, userId])

  const sync = useCallback(() => run(), [run])
  const connect = useCallback(() => run(true), [run])
  const syncIfDue = useCallback(() => {
    if (!active.current || disconnecting.current || AppState.currentState !== 'active') return Promise.resolve(null)
    if (inFlight.current) return inFlight.current
    if (!shouldAutoSync({ connected: connectedRef.current, appState: AppState.currentState, lastAttemptAt: lastAttemptAt.current })) {
      return Promise.resolve(null)
    }
    return run()
  }, [run])

  useEffect(() => {
    if (connected !== true) return
    let timer = null
    let previous = AppState.currentState
    const stop = () => {
      if (timer !== null) clearInterval(timer)
      timer = null
    }
    const start = () => {
      stop()
      if (AppState.currentState !== 'active') return
      syncIfDue()
      timer = setInterval(syncIfDue, HEALTH_SYNC_INTERVAL_MS)
    }
    start()
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active' && previous !== 'active') start()
      else if (state !== 'active') stop()
      previous = state
    })
    return () => { stop(); subscription.remove() }
  }, [connected, syncIfDue])

  const disconnect = async () => {
    if (inFlight.current || disconnecting.current || connectedRef.current !== true) return
    disconnecting.current = true
    setBusy(true)
    try {
      await AsyncStorage.removeItem(key)
      await AsyncStorage.removeItem(`${key}:last-sync`).catch(() => {})
      if (!active.current) return
      connectedRef.current = false
      lastAttemptAt.current = null
      setConnected(false)
      setResult(null)
      setLastSyncedAt(null)
      setMessage('Sync stopped on this device. Previously uploaded totals remain in your account.')
    } catch {
      if (active.current) setMessage('Could not stop synchronization. Try again.')
    } finally {
      disconnecting.current = false
      if (active.current) setBusy(false)
    }
  }

  return <HealthSyncContext.Provider value={{
    connected, busy, result, lastSyncedAt, message,
    connect, sync, syncIfDue, disconnect
  }}>{children}</HealthSyncContext.Provider>
}
