import { createHmac } from 'node:crypto'
import { isIP } from 'node:net'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { prisma } from '@skillflex/db'
import { HttpError } from '../../lib/auth.js'
import { env } from '../../lib/env.js'

export function clientAddress(request: Pick<FastifyRequest, 'headers' | 'ip'>) {
  // Only Vercel's isolated runtime can opt into its overwritten single-IP header.
  // The Worker adapter supplies remoteAddress itself. Fastify trustProxy stays off.
  const header = process.env.VERCEL === '1' ? request.headers['x-vercel-forwarded-for'] : undefined
  const ip = typeof header === 'string' && !header.includes('%') && isIP(header) ? header : request.ip
  return !ip.includes('%') && isIP(ip) === 6 ? new URL(`http://[${ip}]`).hostname : ip
}

// Reserve before bcrypt, so a burst of parallel attempts cannot bypass the limit.
// PostgreSQL serializes updates for one key across all instances. Denied requests
// never move the expiry forward. A missing counter table fails closed.
async function reserve(reply: FastifyReply, scope: string, limit: number, seconds: number) {
  const key = createHmac('sha256', env.JWT_SECRET).update('auth-limit:' + scope).digest('hex')
  const [window] = await prisma.$queryRaw<Array<{ attempts: number; expiresAt: Date; retry: number }>>`
    INSERT INTO public.auth_limits AS bucket (key, attempts, "expiresAt")
    VALUES (${key}, 1, now() + make_interval(secs => ${seconds}::int))
    ON CONFLICT (key) DO UPDATE SET
      attempts = CASE WHEN bucket."expiresAt" <= now() THEN 1
                      ELSE LEAST(bucket.attempts + 1, ${limit + 1}::int) END,
      "expiresAt" = CASE WHEN bucket."expiresAt" <= now() THEN EXCLUDED."expiresAt"
                         ELSE bucket."expiresAt" END
    RETURNING attempts, "expiresAt", ceil(extract(epoch FROM ("expiresAt" - now())))::int AS retry
  `
  if (!window || window.attempts > limit) {
    reply.header('Retry-After', Math.max(1, window?.retry ?? seconds))
    throw new HttpError(429, 'Too many attempts. Please wait and try again.', 'RATE_LIMITED')
  }
  return { key, expiresAt: window.expiresAt }
}

export function limitEndpoint(action: 'login' | 'register') {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    await reserve(reply, 'global', env.AUTH_GLOBAL_PER_MINUTE, 60)
    const login = action === 'login'
    await reserve(reply, `${action}:${clientAddress(request)}`,
      login ? env.AUTH_LOGIN_PER_IP : env.AUTH_REGISTER_PER_IP,
      login ? env.AUTH_LOGIN_WINDOW_SECONDS : env.AUTH_REGISTER_WINDOW_SECONDS)
    // Reclaim old account/IP windows without requiring another scheduler.
    if (Math.random() < 0.01) {
      await prisma.$executeRaw`
        DELETE FROM public.auth_limits WHERE "expiresAt" <= now() AND key IN (
          SELECT key FROM public.auth_limits WHERE "expiresAt" <= now() LIMIT 500
        )
      `
    }
  }
}

export async function limitAccount(reply: FastifyReply, email: string) {
  const window = await reserve(reply, 'account:' + email, env.AUTH_LOGIN_FAILURES, env.AUTH_LOGIN_WINDOW_SECONDS)
  // Do not erase failures from other concurrent requests or a later window.
  return () => prisma.authLimit.updateMany({
    where: { ...window, attempts: { gt: 0 } },
    data: { attempts: { decrement: 1 } },
  })
}
