import { NativeModules, Platform } from 'react-native'
import { uploadDailySteps } from './api'

const health = () => {
  if (Platform.OS !== 'ios') throw new Error('Apple Health is available on iPhone only.')
  const module = NativeModules.LockstepHealth || (__DEV__ ? NativeModules.LockstepControls : null)
  if (!module?.requestHealthAuthorization || !module?.getDailyStepTotals) {
    throw new Error('Rebuild the iOS app to install Apple Health synchronization.')
  }
  return module
}

export const requestHealthAuthorization = () => health().requestHealthAuthorization()
export const getDailyStepTotals = () => health().getDailyStepTotals()

export const syncHealthSteps = async (userId, isActive = () => true) => {
  const snapshot = await getDailyStepTotals()
  if (!isActive()) throw new Error('Account changed during synchronization.')
  if (!Array.isArray(snapshot?.entries)) throw new Error('Apple Health did not return daily step data.')
  const todaySteps = snapshot.entries.find(entry => entry.date === snapshot.today)?.steps ?? null
  if (!snapshot.entries.length) return { today: snapshot.today, todaySteps, syncedAt: null, count: 0 }
  const result = await uploadDailySteps(userId, snapshot)
  return { ...result, today: snapshot.today, todaySteps }
}
