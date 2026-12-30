import { supabase } from './supabase.js'

// Read-only check of the server credential and application schema. Never
// print any credential, user row, raw error body, or request header.
const { error, status } = await supabase.from('users').select('id').limit(1)
if (error) {
  console.error('Database check failed:', { status, code: error.code || null })
  console.error(status === 401 ? 'Check SUPABASE_SERVICE_ROLE_KEY in apps/api/.env against the project API keys.' :
    error.code === '42501' ? 'Check service_role grants in apps/api/supabase/schema.sql.' :
    error.code === 'PGRST205' || error.code === '42P01' ? 'Apply apps/api/supabase/schema.sql to this project.' :
    status === 0 ? 'Check network connectivity and SUPABASE_URL.' : 'Check the Supabase project status and API logs.')
  process.exitCode = 1
} else {
  console.log('Database check passed: server credential can read public.users.')
}
