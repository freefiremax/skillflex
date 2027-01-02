import { safeFrameworkError } from './lib/public-errors.js'
import { randomUUID } from 'node:crypto'
import { auditDenial } from './lib/audit.js'
import Fastify, { type FastifyError, type FastifyReply, type FastifyRequest } from 'fastify'
import cors from '@fastify/cors'
import jwt from '@fastify/jwt'
import multipart from '@fastify/multipart'
import { ZodError } from 'zod'
import { prisma } from '@skillflex/db'
import { env, loadEnv } from './lib/env.js'
import { HttpError } from './lib/auth.js'
import { asDatabaseError } from './lib/db-errors.js'
import { authRoutes } from './modules/auth/routes.js'
import { mentorshipRoutes } from './modules/mentorship/routes.js'
import { curriculumRoutes } from './modules/curriculum/routes.js'
import { submissionRoutes } from './modules/submissions/routes.js'
import { feedbackRoutes } from './modules/feedback/routes.js'
import { mediaRoutes } from './modules/media/routes.js'
import { planRoutes } from './modules/plans/routes.js'
import { practiceRoutes } from './modules/practice/routes.js'
import { progressRoutes } from './modules/progress/routes.js'
import { battleRoutes } from './modules/battles/routes.js'
import { supportRoutes } from './modules/support/routes.js'
import { orgRoutes } from './modules/orgs/routes.js'
import { consentRoutes } from './modules/consent/routes.js'
import { liveRoutes } from './modules/live/routes.js'
import { livePeerRoutes } from './modules/live/peer.js'
import { internalRoutes } from './modules/internal/routes.js'
import { activityRoutes } from './modules/activity/routes.js'

export async function buildApp() {
  loadEnv()
  const app = Fastify({
    requestIdHeader: false,
    genReqId: () => randomUUID(),
    // Playback URLs contain short-lived bearer capabilities.
    logger: { level: 'info', serializers: {
      req: (req) => ({ method: req.method, route: req.routeOptions?.url }),
    } },
    trustProxy: false,
    bodyLimit: 1_048_576, // 1 MB for JSON; video goes through multipart
  })

  app.addHook('onSend', auditDenial)
  app.addHook('onSend', async (_request, reply, payload) => {
    if (reply.statusCode >= 400 && String(reply.getHeader('content-type')).startsWith('application/json')) {
      reply.header('X-SkillFlex-Error', '1')
    }
    return payload
  })
  app.addHook('onRequest', async (_request, reply) => {
    reply.header('Cache-Control', 'private, no-store')
  })

  await app.register(cors, {
    origin: env.CORS_ORIGIN.split(',').map((o) => o.trim()),
    credentials: true,
  })

  await app.register(jwt, {
    secret: env.JWT_SECRET,
    sign: { expiresIn: env.JWT_EXPIRES_IN, algorithm: 'HS256' },
    verify: { algorithms: ['HS256'] },
  })

  await app.register(multipart, {
    limits: {
      // A 2-minute phone recording is ~20 MB; a 45-minute lecture recording is
      // the reason this is not 200 MB. Only local dev posts bytes through here
      // at all — signed-upload providers never touch this limit.
      fileSize: 2 * 1024 * 1024 * 1024, // 2 GB
      files: 1,
    },
  })

  /**
   * One error shape for the whole API. The client can rely on
   * { error: { message, code } } and nothing else.
   *
   * The <FastifyError> generic is required: Fastify 5 types the handler's error
   * as `unknown` by default, so statusCode/code are otherwise unreachable.
   */
  app.setErrorHandler<FastifyError>((error, request, reply) => {
    if (error instanceof ZodError) {
      return reply.code(400).send({
        error: {
          message: 'Some fields need fixing',
          code: 'VALIDATION_ERROR',
          fields: error.issues.map((i) => ({
            path: i.path.filter(part => typeof part === 'number' || /^[a-zA-Z][a-zA-Z0-9]{0,39}$/.test(String(part))).join('.'),
            message: 'Check this field.',
          })),
        },
      })
    }

    if (error instanceof HttpError) {
      return reply.code(error.statusCode).send({
        error: { message: error.message, ...(error.code ? { code: error.code } : {}) },
      })
    }

    const status = error.statusCode ?? 500

    /**
     * A database that is busy, asleep, or misconfigured is not a bug in this
     * code, and answering it with the generic 500 below throws away the only
     * clue anyone gets. Checked before the 500 branch because Prisma errors
     * arrive with no statusCode and would otherwise land there.
     */
    const dbError = asDatabaseError(error)
    if (dbError) {
      request.log.error({ code: dbError.code }, 'database error')
      if (dbError.statusCode === 503) {
        // Tells fetch-based clients and Vercel's edge that this is worth
        // retrying, and roughly when.
        reply.header('retry-after', '3')
      }
      return reply.code(dbError.statusCode).send({
        error: { message: 'Database unavailable', ...(dbError.code ? { code: dbError.code } : {}) },
      })
    }

    const safe = safeFrameworkError(status)
    if (safe.status === 500) request.log.error({ category: safe.code }, 'unhandled error')
    return reply.code(safe.status).send({ error: { message: safe.message, code: safe.code } })
  })

  app.setNotFoundHandler((request, reply) => {
    reply.code(404).send({
      error: { message: `No route for ${request.method}`, code: 'NOT_FOUND' },
    })
  })

  /**
   * Health lives under /api like everything else. Outside it, the SPA rewrite
   * in vercel.json would hand back index.html instead.
   *
   * It probes Postgres rather than just reporting that the process is up. A
   * health check that answers ok:true while the database is unreachable is worse
   * than no health check: the plan for this deploy treated `curl /api/health` as
   * the confirmation that Postgres was wired correctly, and it could never have
   * shown otherwise.
   */
  const health = async (_request: FastifyRequest, reply: FastifyReply) => {
    let dbError: HttpError | undefined
    try {
      // SELECT 1 rather than a table count: it needs no schema, so it separates
      // "cannot reach Postgres" from "migrations have not run".
      await prisma.$queryRaw`SELECT 1`
    } catch (err) {
      dbError = asDatabaseError(err) ?? new HttpError(503, 'The database did not answer', 'DB_UNAVAILABLE')
    }

    if (dbError) {
      reply.code(503)
      _request.log.warn({ category: 'DB_UNAVAILABLE' }, 'health check failed')
    }

    return {
      ok: !dbError,
      db: dbError ? 'down' : 'up',
    }
  }

  app.get('/api/health', health)
  // Kept for local tooling and anything already pointing at the old path.
  app.get('/health', health)

  await app.register(authRoutes, { prefix: '/api/auth' })
  await app.register(curriculumRoutes, { prefix: '/api/curriculum' })
  await app.register(submissionRoutes, { prefix: '/api/submissions' })
  await app.register(feedbackRoutes, { prefix: '/api/feedback' })
  await app.register(mentorshipRoutes, { prefix: '/api/mentorship' })
  await app.register(mediaRoutes, { prefix: '/api/media' })
  await app.register(planRoutes, { prefix: '/api/plans' })
  await app.register(practiceRoutes, { prefix: '/api/practice' })
  await app.register(progressRoutes, { prefix: '/api/progress' })
  await app.register(battleRoutes, { prefix: '/api/battles' })
  await app.register(supportRoutes, { prefix: '/api/support' })
  await app.register(orgRoutes, { prefix: '/api/orgs' })
  await app.register(consentRoutes, { prefix: '/api/consent' })
  await app.register(liveRoutes, { prefix: '/api/live' })
  await app.register(livePeerRoutes, { prefix: '/api/live' })
  await app.register(internalRoutes, { prefix: '/api/internal' })
  await app.register(activityRoutes, { prefix: '/api/activity' })

  return app
}
