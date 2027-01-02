import { enrolledStudent } from '../orgs/enrollment.js'
import type { FastifyInstance } from 'fastify'
import { env } from '../../lib/env.js'
import { limitAccount, limitEndpoint } from './limits.js'
import bcrypt from 'bcryptjs'
import { prisma, readList } from '@skillflex/db'
import {
  registerSchema,
  loginSchema,
  CURRENT_POLICY_VERSION,
  type Language,
} from '@skillflex/shared'
import { badRequest, conflict, forbidden, resolveSession, notFound, verifyToken, unauthorized } from '../../lib/auth.js'
import type { AuthUser } from '../../lib/auth.js'
import { assignInitialMentor } from '../mentorship/service.js'

export async function authRoutes(app: FastifyInstance) {
  /**
   * Students join a college by slug. Mentor applications await operator approval.
   */
  app.post('/register', { onRequest: limitEndpoint('register') }, async (request, reply) => {
    const body = registerSchema.parse(request.body)

    const existing = await prisma.user.findUnique({ where: { email: body.email }, select: { id: true } })
    if (existing) throw conflict('Unable to register this account', 'REGISTRATION_CONFLICT')

    // Students must consent to video recording — the core loop cannot run
    // without it, so refusing here is clearer than failing at upload time.
    if (body.role === 'student' && !body.consentVideoRecording) {
      throw badRequest(
        'Video recording consent is required to use the assignment loop',
        'CONSENT_REQUIRED',
      )
    }

    let orgId: string | null = null
    if (body.role === 'student') {
      if (!body.orgSlug) throw badRequest('orgSlug is required for this role', 'ORG_REQUIRED')
      const org = await prisma.organization.findUnique({ where: { slug: body.orgSlug } })
      if (!org) throw notFound(`No college found with code "${body.orgSlug}"`)
      orgId = org.id
    }

    const passwordHash = await bcrypt.hash(body.password, 10)

    const user = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('skillflex.request_id', ${request.id}, true)`
      const created = await tx.user.create({
        select: { id: true },
        data: { name: body.name, email: body.email, passwordHash, role: body.role },
      })

      if (orgId) {
        await tx.orgMembership.create({
          data: {
            orgId,
            userId: created.id,
            role: 'student',
          },
        })
      }

      if (body.role === 'student') {
        await tx.studentProfile.create({
          data: {
            userId: created.id,
            preferredLanguages: body.preferredLanguages,
          },
        })
        await tx.consentRecord.create({
          data: {
            userId: created.id,
            policyVersion: CURRENT_POLICY_VERSION,
            scope: 'video_recording',
            granted: true,
            guardianName: body.guardianName ?? null,
            guardianEmail: body.guardianEmail ?? null,
          },
        })
      }

      if (body.role === 'mentor') {
        await tx.mentorProfile.create({
          // skills starts empty — the mentor fills it from their profile page.
          data: { userId: created.id, isVerified: false, languages: body.preferredLanguages, skills: [] },
        })
      }

      return created
    }).catch((err: unknown) => {
      if ((err as { code?: string })?.code === 'P2002') {
        throw conflict('Unable to register this account', 'REGISTRATION_CONFLICT')
      }
      throw err
    })

    if (body.role === 'mentor') return reply.code(202).send({ pending: true })

    // Give students a mentor immediately — an empty dashboard on day one is
    // how you lose them before the loop ever starts.
    await assignInitialMentor(user.id).catch(() => {
      app.log.warn({ userId: user.id }, 'initial mentor assignment failed')
    })

    const token = await signFor(app, request.id, body.email, body.password)
    return reply.code(201).send(token)
  })

  app.post('/login', { onRequest: limitEndpoint('login') }, async (request, reply) => {
    const body = loginSchema.parse(request.body)
    const release = await limitAccount(reply, body.email)
    return signFor(app, request.id, body.email, body.password, release)
  })

  app.post('/logout', async (request, reply) => {
    const { sid, sub } = await verifyToken(request)
    const [result] = await prisma.$queryRaw<Array<{ removed: boolean }>>`
      WITH ctx AS MATERIALIZED (SELECT set_config('skillflex.request_id', ${request.id}, true))
      SELECT sf_auth.logout(${sid}::uuid, ${sub}) AS removed FROM ctx
    `
    request.log.info({ removed: result?.removed }, 'auth.logout')
    return reply.code(204).send()
  })

  app.get('/me', async (request) => {
    const { id, name, email, role, org, student, mentor } = await resolveSession(request, true)
    // Legacy profile links can outlive a membership or role change.
    const cohort = role === 'student' && student?.cohort && org
      ? await prisma.cohort.findFirst({
          where: { orgId: org.id, students: { some: { id: student.id, user: enrolledStudent(org.id) } } },
          select: { name: true },
        })
      : null
    return {
      id, name, email, role, org,
      student: role === 'student' && student ? { ...student, cohort: cohort?.name ?? null, preferredLanguages: readList(student.preferredLanguages) as Language[] } : null,
      mentor: role === 'mentor' && mentor ? {
        ...mentor, languages: readList(mentor.languages) as Language[], skills: readList(mentor.skills),
      } : null,
    }
  })
}

type Issued = { id: string; name: string; email: string; role: AuthUser['role']
  sid: string; studentId: string | null; mentorId: string | null }

async function signFor(app: FastifyInstance, requestId: string, email: string, password: string, release?: () => Promise<unknown>) {
  const [row] = await prisma.$queryRaw<Array<{ result: Issued | { pending: true } | null }>>`
    WITH ctx AS MATERIALIZED (SELECT set_config('skillflex.request_id', ${requestId}, true))
    SELECT sf_auth.login(${email}, ${password}, ${env.JWT_EXPIRES_IN}::integer) AS result FROM ctx
  `
  const result = row?.result
  if (!result) {
    app.log.warn('auth.login_denied')
    throw unauthorized('Invalid email or password')
  }
  await release?.()
  if ('pending' in result) {
    app.log.warn('auth.approval_required')
    throw forbidden('Mentor approval required')
  }

  const { id, name, role, sid, studentId, mentorId } = result
  const token = app.jwt.sign({
    sub: id, email, role, sid,
    ...(role === 'student' && studentId ? { studentId } : {}),
    ...(role === 'mentor' && mentorId ? { mentorId } : {}),
  })
  app.log.info('auth.session_issued')
  return { token, user: { id, name, email, role } }
}
