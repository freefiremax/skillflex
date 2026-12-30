import type { FastifyReply, FastifyRequest } from 'fastify'
import { prisma } from '@skillflex/db'

// Preserve attribution through pooled connections without setting session-wide state.
export async function administrativeWrite<T>(
  request: FastifyRequest,
  write: (tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]) => Promise<T>,
) {
  const actor = request.auth
  if (!actor) throw new Error('Missing privileged principal')
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT set_config('skillflex.request_id', ${request.id}, true),
      set_config('skillflex.actor', ${actor.sub}, true) AS actor`
    return write(tx)
  })
}

// Use registered route templates and a closed vocabulary. No raw URL, body,
// headers, error strings, free text or client correlation IDs go to PostgreSQL.
function category(request: FastifyRequest, status: number) {
  const path = request.routeOptions.url ?? ''
  const body = request.body as Record<string, unknown> | undefined
  if (path.startsWith('/api/auth/') && status === 429) return 'auth_limited'
  if (path === '/api/auth/login') return status === 403 ? 'unverified_denied' : 'login_failed'
  if (path === '/api/auth/register' || path === '/api/mentorship/profile') {
    if (body && Object.hasOwn(body, 'isVerified')) return 'approval_denied'
    if (body && (Object.hasOwn(body, 'isActive') || Object.hasOwn(body, 'role') &&
        (path !== '/api/auth/register' || !['student', 'mentor'].includes(String(body.role))))) {
      return 'privilege_denied'
    }
  }
  if (path.startsWith('/api/media/') || path.startsWith('/api/live/recordings/')) return 'recording_denied'
  if ((path.startsWith('/api/curriculum/assignments') && request.method !== 'POST') || path.startsWith('/api/submissions') || path.startsWith('/api/feedback')) return 'assignment_denied'
  if (path.startsWith('/api/orgs/') && path !== '/api/orgs/') return 'institution_denied'
  if (path.startsWith('/api/orgs') || path === '/api/mentorship/health' ||
      (path.startsWith('/api/curriculum/') && request.method === 'POST')) return 'admin_denied'
  if (status === 401) return 'session_denied'
}

// Constant-size local backoff protects the shared pool during anonymous floods.
// PostgreSQL performs cross-instance deduplication, including at worker cold start.
const nextSample = new Map<string, number>()
let nextWarning = 0

export async function auditDenial(request: FastifyRequest, reply: FastifyReply, payload: unknown) {
  if (![400, 401, 403, 404, 429].includes(reply.statusCode)) return payload
  try {
    let code = category(request, reply.statusCode)
    if (!code) return payload
    const actor = request.auth
    if (!actor && (code === 'auth_limited' || code === 'login_failed' || code === 'session_denied')) {
      const now = Date.now()
      if ((nextSample.get(code) ?? 0) > now) return payload
      nextSample.set(code, now + 1000)
    }
    const id = (request.params as { id?: string } | undefined)?.id
    let target: string | null = null
    const cohort = (request.query as { cohortId?: unknown } | undefined)?.cohortId
    if (code === 'institution_denied' && reply.statusCode === 403 && actor?.role === 'college_admin' &&
        request.routeOptions.url === '/api/orgs/attendance-report' && typeof cohort === 'string' &&
        /^c[a-z0-9]{24}$/.test(cohort)) {
      code = 'cross_institution_denied'
      target = cohort
    }
    if (actor && id && /^c[a-z0-9]{24}$/.test(id)) {
      const path = request.routeOptions.url ?? ''
      if (path.startsWith('/api/media/')) {
        target = (await prisma.mediaAsset.findUnique({ where: { id }, select: { id: true } }))?.id ?? null
      } else if (path.startsWith('/api/submissions/')) {
        target = (await prisma.submission.findUnique({ where: { id }, select: { id: true } }))?.id ?? null
      }
      if (target && actor.mentorId && await prisma.mentorAssignment.findFirst({
        where: {
          mentorId: actor.mentorId, endedAt: { not: null },
          student: { submissions: { some: code === 'recording_denied' ? { mediaId: target } : { id: target } } },
        }, select: { id: true },
      })) code = 'former_mentor_denied'
    }
    await prisma.$queryRaw`SELECT sf_audit.denied(${code}, ${actor?.sub ?? null}::text,
      ${target}::text, ${request.id}::uuid)`
  } catch {
    // A failed telemetry write cannot turn a denial into success or leak details.
    if (Date.now() >= nextWarning) {
      nextWarning = Date.now() + 10000
      request.log.warn('security.audit_denial_failed')
    }
  }
  return payload
}
