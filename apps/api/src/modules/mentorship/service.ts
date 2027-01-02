import { prisma, readList } from '@skillflex/db'
import {
  SWITCH_COOLDOWN_DAYS,
  type Language,
  type SwitchReasonCode,
} from '@skillflex/shared'
import { HttpError } from '../../lib/auth.js'

export const verifiedMentor = { isVerified: true, user: { isActive: true, role: 'mentor' } }

/**
 * Count of a mentor's currently-active students (open MentorAssignment rows).
 * Capacity is enforced against this so the pool can't collapse onto one mentor.
 */
async function activeStudentCount(mentorId: string): Promise<number> {
  return prisma.mentorAssignment.count({ where: { mentorId, endedAt: null } })
}

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0]

// Always lock student first, then one destination. Read Committed gives the
// count a fresh snapshot after a competing allocator releases its row lock.
async function lockStudent(tx: Tx, studentId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${studentId}, 8743))`
}

export async function lockMentor(tx: Tx, mentorId: string) {
  await tx.$queryRaw`SELECT id FROM public.mentor_profiles WHERE id = ${mentorId} FOR NO KEY UPDATE`
}

async function admit(tx: Tx, mentorId: string) {
  await lockMentor(tx, mentorId)
  const target = await tx.mentorProfile.findUnique({ where: { id: mentorId, ...verifiedMentor } })
  if (!target) return 'unavailable'
  if (!target.isAcceptingStudents) return 'paused'
  const active = await tx.mentorAssignment.count({ where: { mentorId, endedAt: null } })
  return active < target.maxActiveStudents ? 'open' : 'full'
}

export async function currentMentorFor(studentId: string, db: Tx = prisma) {
  return db.mentorAssignment.findFirst({
    where: { studentId, endedAt: null },
    include: { mentor: { include: { user: { select: { name: true, isActive: true, role: true } } } } },
    orderBy: { startedAt: 'desc' },
  })
}

/**
 * Pick a mentor for a brand-new student: language overlap first (the whole
 * multilingual premise), then most spare capacity to keep the pool balanced.
 */
export async function assignInitialMentor(userId: string) {
  const student = await prisma.studentProfile.findUnique({ where: { userId } })
  if (!student) return null

  const already = await currentMentorFor(student.id)
  if (already) return already

  const langs = readList(student.preferredLanguages) as Language[]
  const candidates = await prisma.mentorProfile.findMany({
    where: { ...verifiedMentor, isAcceptingStudents: true },
    include: { user: { select: { name: true } } },
  })

  const ranked = (
    await Promise.all(
      candidates.map(async (m) => {
        const active = await activeStudentCount(m.id)
        if (active >= m.maxActiveStudents) return null
        const mentorLangs = readList(m.languages) as Language[]
        const overlap = mentorLangs.filter((l) => langs.includes(l)).length
        const spare = m.maxActiveStudents - active
        return { mentor: m, overlap, spare }
      }),
    )
  ).filter((x): x is NonNullable<typeof x> => x !== null)

  if (ranked.length === 0) return null

  ranked.sort((a, b) => b.overlap - a.overlap || b.spare - a.spare)
  // Ranking is advisory. Retry a different candidate in a fresh transaction
  // if a seat disappears, without holding locks on multiple mentors.
  for (const { mentor } of ranked) {
    const assignment = await prisma.$transaction(async (tx) => {
      await lockStudent(tx, student.id)
      const existing = await currentMentorFor(student.id, tx)
      if (existing) return existing
      if (await admit(tx, mentor.id) !== 'open') return null
      await tx.mentorAssignment.create({ data: { studentId: student.id, mentorId: mentor.id } })
      await tx.mentorSwitchEvent.create({
        data: { studentId: student.id, toMentorId: mentor.id, reasonCode: 'initial_assignment' },
      })
      return currentMentorFor(student.id, tx)
    }, { isolationLevel: 'ReadCommitted' })
    if (assignment) return assignment
  }
  return null
}

export function switchWindow(lastChoice: Date | null, serverTime = new Date()) {
  const until = lastChoice && new Date(lastChoice.getTime() + SWITCH_COOLDOWN_DAYS * 86_400_000)
  const nextSwitchAt = until && until > serverTime ? until : null
  return { serverTime, nextSwitchAt, canSwitch: nextSwitchAt === null }
}

export async function switchEligibility(studentId: string, db: Tx = prisma) {
  const last = await db.mentorSwitchEvent.findFirst({
    where: { studentId, reasonCode: { not: 'initial_assignment' } },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  })
  return switchWindow(last?.createdAt ?? null)
}

/**
 * The switch. Append-only: close the current assignment, open a new one, log
 * the reason. Guarded by a cooldown (anti-thrash) and the target's capacity.
 */
export async function switchMentor(input: {
  studentId: string
  toMentorId: string
  reasonCode: SwitchReasonCode
  note?: string
}) {
  const { studentId, toMentorId, reasonCode, note } = input

  return prisma.$transaction(async (tx) => {
    await lockStudent(tx, studentId)
    const active = await currentMentorFor(studentId, tx)
    if (active?.mentorId === toMentorId) {
      throw new HttpError(409, 'That is already your mentor', 'SAME_MENTOR')
    }
    const { canSwitch } = await switchEligibility(studentId, tx)
    if (!canSwitch) {
      throw new HttpError(429, 'Please wait seven days between mentor switches.', 'SWITCH_COOLDOWN')
    }
    const status = await admit(tx, toMentorId)
    if (status === 'unavailable') throw new HttpError(404, 'That mentor is unavailable')
    if (status === 'paused') throw new HttpError(409, 'That mentor is not accepting students', 'MENTOR_PAUSED')
    if (status === 'full') throw new HttpError(409, 'That mentor is at capacity right now', 'MENTOR_FULL')

    // PostgreSQL now() would backdate a choice to before any lock wait.
    const at = new Date()
    if (active) {
      await tx.mentorAssignment.update({
        where: { id: active.id },
        data: { endedAt: at },
      })
    }
    await tx.mentorAssignment.create({ data: { studentId, mentorId: toMentorId, startedAt: at } })
    await tx.mentorSwitchEvent.create({
      data: {
        studentId,
        createdAt: at,
        fromMentorId: active?.mentorId ?? null,
        toMentorId,
        reasonCode,
        note: note ?? null,
      },
    })
    return currentMentorFor(studentId, tx)
  }, { isolationLevel: 'ReadCommitted' })
}

/** Directory search: filter by language and/or skill, show remaining capacity. */
export async function searchMentors(filter: { language?: Language; skill?: string; q?: string }) {
  const mentors = await prisma.mentorProfile.findMany({
    where: { ...verifiedMentor, isAcceptingStudents: true },
    include: { user: { select: { name: true } } },
  })

  const results = await Promise.all(
    mentors.map(async (m) => {
      const languages = readList(m.languages) as Language[]
      const skills = readList(m.skills)
      const active = await activeStudentCount(m.id)
      return {
        id: m.id,
        name: m.user.name,
        headline: m.headline,
        bio: m.bio,
        languages,
        skills,
        hasCapacity: active < m.maxActiveStudents,
        spare: Math.max(0, m.maxActiveStudents - active),
      }
    }),
  )

  return results.filter((m) => {
    if (filter.language && !m.languages.includes(filter.language)) return false
    if (filter.skill && !m.skills.includes(filter.skill)) return false
    if (filter.q) {
      const hay = `${m.name} ${m.headline ?? ''} ${m.bio ?? ''}`.toLowerCase()
      if (!hay.includes(filter.q.toLowerCase())) return false
    }
    return true
  })
}
