import { useCallback, useEffect, useRef, useState } from 'react'
import { useIsFocused } from '@react-navigation/native'
import { AppState } from 'react-native'

// Each screen owns its request. Ignore obsolete results on blur, scope
// changes, or account changes, even if the HTTP request has not completed.
export default function useGroupQuery(load, key) {
  const focused = useIsFocused()
  const [revision, setRevision] = useState(0)
  const [state, setState] = useState({ key: null, data: null, error: '', loading: true })
  const refresh = useCallback(() => setRevision(value => value + 1), [])
  const loadRef = useRef(load)
  loadRef.current = load
  useEffect(() => {
    if (!focused) return
    let active = true
    setState({ key, data: null, error: '', loading: true })
    Promise.resolve().then(() => loadRef.current()).then(data => {
      if (active) setState({ key, data, error: '', loading: false })
    }).catch(error => {
      if (active) setState({ key, data: null, error: error.message || 'Something went wrong. Try again.', loading: false })
    })
    return () => { active = false }
  }, [focused, key, revision])
  useEffect(() => {
    if (!focused) return
    let previous = AppState.currentState
    const sub = AppState.addEventListener('change', next => {
      if (next === 'active' && previous !== 'active') refresh()
      previous = next
    })
    return () => sub.remove()
  }, [focused, refresh])
  return { ...(state.key === key ? state : { data: null, error: '', loading: true }), refresh }
}
