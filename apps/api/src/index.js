import { createApp } from './app.js'
import { supabase, authClient } from './supabase.js'

const port = process.env.PORT || 4000
createApp(supabase, authClient).listen(port, () => {
  console.log(`Lockstep API listening on ${port}`)
})
