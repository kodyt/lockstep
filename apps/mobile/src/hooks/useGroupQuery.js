import { useCallback, useEffect, useRef, useState } from 'react'
import { useIsFocused } from '@react-navigation/native'
import { AppState } from 'react-native'

// Each screen owns its request. Ignore obsolete results on blur, scope
// changes, or account changes, even if the HTTP request has not completed.
export default function useGroupQuery(load, key, {
  refreshIntervalMs = 0, refreshKey = null, keepPreviousData = false
} = {}) {
  const focused = useIsFocused()
  const [revision, setRevision] = useState(0)
  const [state, setState] = useState({ key: null, data: null, error: '', loading: true, refreshing: false })
  const refresh = useCallback(() => setRevision(value => value + 1), [])
  const loadRef = useRef(load)
  loadRef.current = load
  useEffect(() => {
    if (!focused) return
    let active = true
    const loadCurrent = loadRef.current
    setState(previous => {
      const retain = keepPreviousData && previous.key === key && previous.data !== null
      return { key, data: retain ? previous.data : null, error: '', loading: !retain, refreshing: retain }
    })
    Promise.resolve().then(loadCurrent).then(data => {
      if (active) setState({ key, data, error: '', loading: false, refreshing: false })
    }).catch(error => {
      // Never continue displaying potentially private group data after an error
      // (for example, membership revoked while the leaderboard was open).
      if (active) setState({ key, data: null, error: error.message || 'Something went wrong. Try again.', loading: false, refreshing: false })
    })
    return () => { active = false }
  }, [focused, key, revision, refreshKey, keepPreviousData])
  useEffect(() => {
    if (!focused) return
    let previous = AppState.currentState
    let timer = null
    const stop = () => {
      if (timer !== null) clearInterval(timer)
      timer = null
    }
    const start = () => {
      stop()
      if (refreshIntervalMs > 0 && AppState.currentState === 'active') {
        timer = setInterval(() => { if (AppState.currentState === 'active') refresh() }, refreshIntervalMs)
      }
    }
    start()
    const sub = AppState.addEventListener('change', next => {
      if (next === 'active' && previous !== 'active') { refresh(); start() }
      else if (next !== 'active') stop()
      previous = next
    })
    return () => { stop(); sub.remove() }
  }, [focused, refresh, refreshIntervalMs])
  return { ...(state.key === key ? state : { data: null, error: '', loading: true, refreshing: false }), refresh }
}
