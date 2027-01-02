import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

test('authentication and seed sources no longer contain the shared demo credential or login shortcut', () => {
  const auth = readFileSync(new URL('../apps/web/src/features/auth/AuthPage.tsx', import.meta.url), 'utf8')
  const seed = readFileSync(new URL('../packages/db/prisma/seed.ts', import.meta.url), 'utf8')
  // Keep the regression fixture out of distributable application code.
  const retired = ['password', 123].join('')
  assert.ok(!auth.includes(retired) && !seed.includes(retired))
  assert.ok(!auth.includes('Demo logins'))
  assert.ok(!auth.includes('Demo code'))
  assert.match(seed, /SKILLFLEX_LOCAL_SEED_PASSWORD/)
  assert.match(seed, /inet_server_addr\(\) IS NULL/)
  assert.doesNotMatch(seed, /console\.log\(password\)/)
})
