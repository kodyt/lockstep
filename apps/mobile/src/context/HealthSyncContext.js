import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { requestHealthAuthorization, syncHealthSteps } from '../services/healthkit'

const HealthSyncContext = createContext(null)
export const useHealthSync = () => useContext(HealthSyncContext)

// Mount one provider per authenticated account. Pairing is local and explicit:
// a different account never inherits this account's consent to upload steps.
export function HealthSyncProvider({ userId, children }) {
  const key = `@lockstep/health-sync:${userId}`
  const active = useRef(true)
  const inFlight = useRef(false)
  const [connected, setConnected] = useState(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const [lastSyncedAt, setLastSyncedAt] = useState(null)
  const [message, setMessage] = useState('')

  useEffect(() => {
    active.current = true
    Promise.all([AsyncStorage.getItem(key), AsyncStorage.getItem(`${key}:last-sync`).catch(() => null)]).then(([value, last]) => {
      if (active.current) {
        setConnected(value === 'true')
        if (value === 'true' && last && Number.isFinite(Date.parse(last))) setLastSyncedAt(last)
      }
    }).catch(() => {
      if (active.current) setConnected(false)
    })
    return () => { active.current = false }
  }, [key])

  const run = useCallback(async (connect = false) => {
    if (inFlight.current || !active.current || (!connect && connected !== true)) return
    inFlight.current = true
    setBusy(true)
    setMessage('')
    try {
      if (connect) {
        await requestHealthAuthorization()
        if (!active.current) return
        await AsyncStorage.setItem(key, 'true')
        if (!active.current) return
        setConnected(true)
      }
      const next = await syncHealthSteps(userId, () => active.current)
      if (!active.current) return
      setResult(next)
      if (next.syncedAt) {
        setLastSyncedAt(next.syncedAt)
        // A local cache failure must not misreport a successful server upload.
        AsyncStorage.setItem(`${key}:last-sync`, next.syncedAt).catch(() => {})
        setMessage(next.todaySteps === null ? 'History synced. No step data available for today.' : '')
      } else {
        setMessage('No Apple Health step data available. Check Health permissions or try on your iPhone. Previously synced totals are unchanged.')
      }
    } catch (error) {
      if (active.current) setMessage(error?.message || 'Unable to synchronize Apple Health.')
    } finally {
      inFlight.current = false
      if (active.current) setBusy(false)
    }
  }, [connected, key, userId])

  useEffect(() => {
    if (connected !== true) return
    run()
    let previous = AppState.currentState
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active' && previous !== 'active') run()
      previous = state
    })
    return () => subscription.remove()
  }, [connected, run])

  const disconnect = async () => {
    if (inFlight.current || connected !== true) return
    inFlight.current = true
    setBusy(true)
    try {
      await AsyncStorage.removeItem(key)
      await AsyncStorage.removeItem(`${key}:last-sync`).catch(() => {})
      if (!active.current) return
      setConnected(false)
      setResult(null)
      setLastSyncedAt(null)
      setMessage('Sync stopped on this device. Previously uploaded totals remain in your account.')
    } catch {
      if (active.current) setMessage('Could not stop synchronization. Try again.')
    } finally {
      inFlight.current = false
      if (active.current) setBusy(false)
    }
  }

  return <HealthSyncContext.Provider value={{
    connected, busy, result, lastSyncedAt, message,
    connect: () => run(true), sync: () => run(), disconnect
  }}>{children}</HealthSyncContext.Provider>
}
