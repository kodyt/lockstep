import { createClient } from '@supabase/supabase-js'
import 'dotenv/config'

const supabaseUrl = process.env.SUPABASE_URL
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY
const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY

if (!supabaseUrl || !supabaseKey || !publishableKey) {
  throw new Error('Missing SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY or SUPABASE_PUBLISHABLE_KEY.')
}
if (publishableKey === supabaseKey || publishableKey.startsWith('sb_secret_')) {
  throw new Error('SUPABASE_PUBLISHABLE_KEY must be a public/publishable key, not the server secret.')
}

export const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: {
    persistSession: false,
    autoRefreshToken: false
  }
})

// Verify user JWTs with the publishable key, independently of the privileged
// database client. The server secret is necessary only for database access.
export const authClient = createClient(supabaseUrl, publishableKey, {
  auth: {
    persistSession: false,
    autoRefreshToken: false
  }
})
