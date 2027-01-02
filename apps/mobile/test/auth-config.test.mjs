import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { isValidRecoveryCode } from '../src/services/passwordRecovery.js'

test('local Supabase email OTP length is compatible with the mobile recovery validator', () => {
  const configFile = new URL('../../../supabase/config.jsonc', import.meta.url)
  const { config, error } = ts.parseConfigFileTextToJson('config.jsonc', readFileSync(configFile, 'utf8'))
  assert.equal(error, undefined, 'Supabase config JSONC must parse')
  const length = config.auth.email.otp_length
  assert.ok(Number.isInteger(length) && length >= 6 && length <= 10)
  assert.ok(isValidRecoveryCode('0'.repeat(length)), 'Local Supabase email OTP length must match the mobile client; separately verify the hosted Auth setting')
  assert.equal(isValidRecoveryCode('12345'), false)
  assert.equal(isValidRecoveryCode('12345678901'), false)
  const recoveryTemplate = readFileSync(new URL('../../../supabase/templates/recovery-code.html', import.meta.url), 'utf8')
  assert.match(recoveryTemplate, /\{\{\s*\.Token\s*\}\}/)
  assert.doesNotMatch(recoveryTemplate, /\{\{\s*\.(?:ConfirmationURL|TokenHash)\s*\}\}/)
})
