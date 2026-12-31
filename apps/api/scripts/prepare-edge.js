import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('../../..', import.meta.url))
const api = join(root, 'apps/api')
const target = join(root, 'supabase/functions/api')
const generated = join(target, 'generated')
await mkdir(generated, { recursive: true })

// Bundle only API source, never .env, tests, local DB credentials, or node_modules.
const lock = JSON.parse(await readFile(join(root, 'package-lock.json'), 'utf8'))
const imports = {}
for (const pkg of ['express', 'cors', 'nanoid', '@supabase/supabase-js']) {
  const version = lock.packages['apps/api/node_modules/' + pkg]?.version
    ?? lock.packages['node_modules/' + pkg]?.version
  if (!version) throw new Error('Missing locked dependency: ' + pkg)
  imports[pkg] = 'npm:' + pkg + '@' + version
}
for (const file of ['app.js', 'auth.js', 'stepDates.js', 'leaderboard.js', 'privacy.js', 'nameModeration.js']) {
  await writeFile(join(generated, file), await readFile(join(api, 'src', file)))
}
await writeFile(join(target, 'deno.json'), JSON.stringify({ nodeModulesDir: 'none', imports }, null, 2) + '\n')
console.log('Prepared supabase/functions/api from the tested API source.')
