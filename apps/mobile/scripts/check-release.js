const fs = require('fs')
const path = require('path')
const dotenv = require('dotenv')
const envFile = path.join(__dirname, '../.env')
const local = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {}
const env = { ...local, ...process.env }
const fail = message => { console.error(message); process.exitCode = 1 }
const project = env.EXPO_PUBLIC_SUPABASE_URL
const key = env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.EXPO_PUBLIC_SUPABASE_ANON_KEY
if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(project || '')) fail('Set EXPO_PUBLIC_SUPABASE_URL to your hosted Supabase project HTTPS URL.')
let publicKey = key?.startsWith('sb_publishable_')
if (!publicKey && key?.split('.').length === 3) {
  try { publicKey = JSON.parse(Buffer.from(key.split('.')[1], 'base64url')).role === 'anon' } catch {}
}
if (!publicKey) fail('Set the PUBLIC publishable/anon key. Never use a service role key.')
if (env.EXPO_PUBLIC_API_BASE && !/^https:\/\/[^/]+\/.+/.test(env.EXPO_PUBLIC_API_BASE)) fail('Release API base must be an HTTPS URL or omitted to use Supabase Edge Functions.')
if (env.EXPO_PUBLIC_API_BASE && /localhost|127\.0\.0\.1|\.local(?:[:/]|$)/i.test(env.EXPO_PUBLIC_API_BASE)) fail('Release API cannot use a local host.')
if (Object.keys(env).some(key => key.startsWith('EXPO_PUBLIC_') && /SECRET|SERVICE_ROLE|PASSWORD|PRIVATE_KEY/i.test(key))) fail('Remove server secrets from EXPO_PUBLIC_ variables.')
if (!process.exitCode) console.log('Release environment preflight passed (no credentials printed).')
