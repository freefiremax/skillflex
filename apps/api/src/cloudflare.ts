import { isIP } from 'node:net'
import type { buildApp } from './app.js'
import { loadEnv } from './lib/env.js'

export interface CloudflareEnv {
  ASSETS?: {
    fetch: (request: Request) => Promise<Response>
  }
  [key: string]: unknown
}

let appPromise: ReturnType<typeof buildApp> | undefined

async function getApp(cfEnv?: Record<string, unknown>) {
  if (cfEnv) {
    process.env.CLOUDFLARE = 'true'
    loadEnv(cfEnv)
  }
  if (!appPromise) {
    // Import the Prisma singleton only after Worker bindings select the pg adapter.
    appPromise = import('./app.js').then(({ buildApp }) => buildApp())
    appPromise.catch(() => {
      appPromise = undefined
    })
  }
  const app = await appPromise
  await app.ready()
  return app
}

export function workerAddress(headers: Headers) {
  // Same-zone Worker subrequests may supply their own x-real-ip.
  const ip = headers.get('cf-connecting-ip')
  return !headers.has('cf-worker') && ip && !ip.includes('%') && isIP(ip) ? ip : '127.0.0.1'
}

export default {
  async fetch(request: Request, env: CloudflareEnv, _ctx: unknown): Promise<Response> {
    const url = new URL(request.url)

    // Route non-API requests to static assets if available (e.g. Cloudflare Worker with Assets or Pages)
    if (!url.pathname.startsWith('/api') && env.ASSETS) {
      return env.ASSETS.fetch(request)
    }

    try {
      // Bound the buffer before Fastify injection, including chunked bodies.
      const reader = request.body?.getReader()
      const chunks: Uint8Array[] = []
      let bytes = 0
      while (reader) {
        const { done, value } = await reader.read()
        if (done) break
        bytes += value.byteLength
        if (bytes > 1_048_576) {
          await reader.cancel().catch(() => {})
          return Response.json({ error: { message: 'Request too large' } }, { status: 413 })
        }
        chunks.push(value)
      }
      const app = await getApp(env)

      const headers: Record<string, string> = {}
      request.headers.forEach((value, key) => {
        headers[key] = value
      })

      const res = await app.inject({
        remoteAddress: workerAddress(request.headers),
        method: request.method as any,
        url: url.pathname + url.search,
        headers,
        payload: bytes ? Buffer.concat(chunks, bytes) : undefined,
      })

      const responseHeaders = new Headers()
      for (const [key, value] of Object.entries(res.headers)) {
        if (Array.isArray(value)) {
          for (const v of value) responseHeaders.append(key, v)
        } else if (value !== undefined) {
          responseHeaders.set(key, String(value))
        }
      }

      const noBody = request.method === 'HEAD' || [204, 205, 304].includes(res.statusCode)
      return new Response(noBody ? null : res.rawPayload, {
        status: res.statusCode,
        headers: responseHeaders,
      })
    } catch {
      console.error('[cloudflare] API initialization or request failed')
      return new Response(
        JSON.stringify({
          error: {
            code: 'BOOT_FAILED',
            message: 'API unavailable',
          },
        }),
        {
          status: 500,
          headers: { 'content-type': 'application/json' },
        },
      )
    }
  },

  async scheduled(_event: unknown, env: CloudflareEnv, _ctx: unknown): Promise<void> {
    console.log('[cloudflare] Running scheduled retention sweep...')
    try {
      const app = await getApp(env)
      const { purgeExpiredMedia } = await import('./jobs/retention.js')
      const purged = await purgeExpiredMedia(app.log)
      console.log(`[cloudflare] Retention sweep purged ${purged} expired assets.`)
    } catch {
      console.error('[cloudflare] Retention sweep failed')
    }
  },
}
