import { useEffect, useState } from 'react'
import { AppState } from 'react-native'
import { useIsFocused } from '@react-navigation/native'
import { localDateKey } from '../services/api'

// Refresh the date boundary even if the screen stays open past midnight and
// Apple Health is disconnected. No timer runs while the screen is blurred.
export default function useLocalDateKey() {
  const focused = useIsFocused()
  const [day, setDay] = useState(localDateKey)
  useEffect(() => {
    if (!focused) return
    const update = () => setDay(localDateKey())
    let timer
    const stop = () => { if (timer !== undefined) clearInterval(timer); timer = undefined }
    const start = () => { stop(); update(); timer = setInterval(update, 60_000) }
    if (AppState.currentState === 'active') start()
    else update()
    const subscription = AppState.addEventListener('change', state => state === 'active' ? start() : stop())
    return () => { stop(); subscription.remove() }
  }, [focused])
  return day
}
