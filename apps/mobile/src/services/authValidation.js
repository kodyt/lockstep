import { nameValidation } from '../../../api/src/nameModeration.js'

export const isValidEmail = value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())

export const validatePassword = value => {
  if (value.length < 6) return 'Password must be at least 6 characters.'
  if (!/[A-Za-z]/.test(value) || !/\d/.test(value)) return 'Password must include at least one letter and one number.'
  return null
}

export const validateName = value => nameValidation(value)
export const validateGroupName = value => nameValidation(value, 'group')
