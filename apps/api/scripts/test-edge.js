import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../..', import.meta.url))
const installedDeno = join(homedir(), '.deno', 'bin', process.platform === 'win32' ? 'deno.exe' : 'deno')
const deno = process.env.DENO || (existsSync(installedDeno) ? installedDeno : 'deno')
const config = 'supabase/functions/api/deno.json'

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: root, stdio: 'inherit', env: { ...process.env, NODE_ENV: 'test' }
  })
  if (result.error) {
    console.error('Could not run ' + command + ': ' + result.error.message)
    process.exit(1)
  }
  if (result.status !== 0) process.exit(result.status ?? 1)
}

run(process.execPath, ['apps/api/scripts/prepare-edge.js'])
// Use npm-installed locked dependencies for offline validation. Hosted
// Supabase resolves the same pinned npm imports using the function config.
run(deno, ['check', '--node-modules-dir=manual', '--config', config, 'supabase/functions/api/index.ts'])
run(deno, ['test', '--no-check', '--node-modules-dir=manual', '--config', config,
  '--allow-read', '--allow-env', 'supabase/functions/api/gateway_test.js'])
