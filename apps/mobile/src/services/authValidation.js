export const isValidEmail = value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())

export const validatePassword = value => {
  if (value.length < 6) return 'Password must be at least 6 characters.'
  if (!/[A-Za-z]/.test(value) || !/\d/.test(value)) return 'Password must include at least one letter and one number.'
  return null
}

export const validateName = value => {
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > 50 || trimmed.includes('@') || /[\u0000-\u001f\u007f]/.test(value)) {
    return 'Enter a display name, not an email address (1–50 characters).'
  }
  return null
}
