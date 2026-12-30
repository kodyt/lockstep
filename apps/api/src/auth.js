export class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

// Display names are public within a group. Never fall back to an email.
export const isDisplayName = value =>
  typeof value === 'string' && value.trim().length >= 1 &&
  value.trim().length <= 50 && !value.includes('@') && !/[\u0000-\u001f\u007f]/.test(value)

export const publicName = value => isDisplayName(value) ? value.trim() : 'Member'

export const authenticate = supabase => async (req, res, next) => {
  res.set('Cache-Control', 'no-store')
  const header = req.get('Authorization') || ''
  const match = /^Bearer ([^\s]+)$/i.exec(header)
  if (!match) return res.status(401).json({ error: 'Authentication required' })

  try {
    // This verifies the token with Supabase Auth, not just its decoded claims.
    const { data, error } = await supabase.auth.getUser(match[1])
    if (error || !data?.user?.id) {
      // Log only non-sensitive diagnostic fields. Never log the JWT, headers,
      // SDK error body, email, or credentials.
      if (error && process.env.NODE_ENV !== 'test') {
        console.warn('Supabase token verification failed:', {
          status: error.status ?? null,
          code: error.code ?? null,
          type: error.name ?? null
        })
      }
      const unavailable = error && (error.name === 'AuthRetryableFetchError' || error.status === 0 || error.status >= 500)
      return res.status(unavailable ? 503 : 401).json({
        error: unavailable ? 'Authentication service unavailable' : 'Invalid or expired session'
      })
    }
    req.authUser = data.user

    // Legacy callers may still include identity fields, but they cannot
    // override the verified identity. Reject attempted impersonation.
    for (const source of [req.query, req.body]) {
      for (const key of ['userId', 'authUserId']) {
        if (source?.[key] !== undefined && source[key] !== req.authUser.id) {
          return res.status(403).json({ error: 'Cannot act as another user' })
        }
      }
    }
    next()
  } catch {
    res.status(503).json({ error: 'Authentication service unavailable' })
  }
}
