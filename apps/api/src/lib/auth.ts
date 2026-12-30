import type { FastifyReply, FastifyRequest } from 'fastify'
import { prisma } from '@skillflex/db'
import { ROLES, type Role } from '@skillflex/shared'

/** Shape of our JWT payload. */
export interface AuthUser {
  sub: string // user id
  email: string
  role: Role
  studentId?: string // StudentProfile.id when role === 'student'
  mentorId?: string // MentorProfile.id when role === 'mentor'
}

declare module 'fastify' {
  interface FastifyRequest {
    auth?: AuthUser
  }
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: AuthUser & { sid: string }
    user: AuthUser & { sid: string; exp: number }
  }
}

export class HttpError extends Error {
  constructor(
    public statusCode: number,
    message: string,
    public code?: string,
  ) {
    super(message)
  }
}

export const badRequest = (m: string, code?: string) => new HttpError(400, m, code)
export const unauthorized = (m = 'Not signed in') => new HttpError(401, m)
export const forbidden = (m = 'Not allowed') => new HttpError(403, m)
export const notFound = (m = 'Not found') => new HttpError(404, m)
export const conflict = (m: string, code?: string) => new HttpError(409, m, code)

interface Identity {
  id: string
  email: string
  name: string
  role: Role
  studentId: string | null
  mentorId: string | null
}
interface Profile {
  org: { id: string; name: string } | null
  student: { id: string; preferredLanguages: unknown; cohort: string | null } | null
  mentor: {
    id: string; headline: string | null; bio: string | null; languages: unknown; skills: unknown
    maxActiveStudents: number; isAcceptingStudents: boolean
  } | null
}

// Logout accepts an already removed session, but still needs an authentic token.
export async function verifyToken(request: FastifyRequest) {
  try {
    await request.jwtVerify()
    const { sub, role, sid, exp } = request.user
    if (typeof sub === 'string' && sub && ROLES.includes(role) && Number.isSafeInteger(exp)
      && exp > Date.now() / 1000 && typeof sid === 'string'
      && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(sid)) {
      return { sub, role, sid }
    }
  } catch {
    // Do not include token parser errors or headers in logs.
  }
  request.log.warn('auth.token_rejected')
  throw unauthorized()
}

export async function resolveSession(request: FastifyRequest, details: true): Promise<Identity & Profile>
export async function resolveSession(request: FastifyRequest, details: false): Promise<Identity>
export async function resolveSession(request: FastifyRequest, details: boolean) {
  const { sub, role, sid } = await verifyToken(request)
  const [row] = await prisma.$queryRaw<Array<{ account: (Identity & Partial<Profile>) | null }>>`
    SELECT sf_auth.resolve(${sid}::uuid, ${sub}, ${details}) AS account
  `
  const account = row?.account
  if (!account || account.role !== role) {
    request.log.warn('auth.session_rejected')
    throw unauthorized()
  }
  const auth: AuthUser = { sub, role, email: account.email }
  if (role === 'mentor' && account.mentorId) auth.mentorId = account.mentorId
  if (role === 'student' && account.studentId) auth.studentId = account.studentId
  request.auth = auth
  return account
}

export async function requireAuth(request: FastifyRequest, _reply: FastifyReply) {
  await resolveSession(request, false)
}

/** preHandler factory: requires auth AND one of the given roles. */
export function requireRole(...roles: Role[]) {
  return async function (request: FastifyRequest, reply: FastifyReply) {
    await requireAuth(request, reply)
    if (!request.auth || !roles.includes(request.auth.role)) {
      throw forbidden(`Requires role: ${roles.join(' or ')}`)
    }
  }
}

/** Narrowing helpers so route handlers stay free of non-null assertions. */
export function currentUser(request: FastifyRequest): AuthUser {
  if (!request.auth) throw unauthorized()
  return request.auth
}

export function currentStudentId(request: FastifyRequest): string {
  const user = currentUser(request)
  if (!user.studentId) throw forbidden('This account has no student profile')
  return user.studentId
}

export function currentMentorId(request: FastifyRequest): string {
  const user = currentUser(request)
  if (!user.mentorId) throw forbidden('This account has no mentor profile')
  return user.mentorId
}
