import { test } from 'node:test'
import assert from 'node:assert/strict'
import worker, { workerAddress } from '../apps/api/src/cloudflare.ts'
import { clientAddress } from '../apps/api/src/modules/auth/limits.ts'
import { loadEnv } from '../apps/api/src/lib/env.ts'

test('only a single platform client address is trusted at its own edge', () => {
  const original = process.env.VERCEL
  try {
    delete process.env.VERCEL
    const ip = '127.0.0.1'
    const headers = { 'x-forwarded-for': '192.0.2.1', 'x-vercel-forwarded-for': '192.0.2.2' }
    assert.equal(clientAddress({ ip, headers }), ip)
    assert.equal(workerAddress(new Headers(headers)), ip)
    process.env.VERCEL = '1'
    assert.equal(clientAddress({ ip, headers }), '192.0.2.2')
    const cf = { 'cf-connecting-ip': '192.0.2.3' }
    assert.equal(workerAddress(new Headers(cf)), '192.0.2.3')
    assert.equal(workerAddress(new Headers({ ...cf, 'cf-worker': 'example.test' })), ip)
    for (const bad of ['192.0.2.1, 192.0.2.2', 'unknown', 'fe80::1%eth0']) {
      assert.equal(workerAddress(new Headers({ 'cf-connecting-ip': bad })), ip)
      assert.equal(clientAddress({ ip, headers: { 'x-vercel-forwarded-for': bad } }), ip)
    }
    assert.equal(clientAddress({ ip: '2001:db8:0::1', headers: {} }),
      clientAddress({ ip: '2001:db8::1', headers: {} }))
  } finally {
    if (original === undefined) delete process.env.VERCEL
    else process.env.VERCEL = original
  }
})

test('Worker bounds API requests before initializing the application', async () => {
  const request = new Request('https://example.test/api/media', {
    method: 'POST', body: new Uint8Array(1_048_577),
  })
  assert.equal((await worker.fetch(request, {})).status, 413)
})

test('hosted environments reject local media and incomplete storage settings', () => {
  const original = process.env
  try {
    for (const [provider, problem] of [
      ['local', /Private cloud storage/], ['r2', /R2_SECRET_ACCESS_KEY/],
      ['supabase', /SUPABASE_SERVICE_ROLE_KEY/],
    ]) {
      process.env = { NODE_ENV: 'production', MEDIA_PROVIDER: provider,
        DATABASE_URL: 'postgresql://localhost/phase_tests', JWT_SECRET: crypto.randomUUID() }
      assert.throws(() => loadEnv(), problem)
      for (const value of ['*', 'https://*.example.test', 'http://localhost', 'https://example.test/path']) {
        process.env.CORS_ORIGIN = value
        assert.throws(() => loadEnv(), /CORS_ORIGIN/)
      }
      process.env.CORS_ORIGIN = 'https://example.test, https://other.example.test'
      assert.throws(() => loadEnv(), error => problem.test(error.message) && !/CORS_ORIGIN/.test(error.message))
    }
  } finally {
    process.env = original
  }
})
