import { enrolledStudent } from './enrollment.js'
import { verifiedMentor } from '../mentorship/service.js'
import { bestEvaluations } from '../submissions/scoring.js'
import { administrativeWrite } from '../../lib/audit.js'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { prisma, readList, readObjectList, readRecord } from '@skillflex/db'
import {
  createOrgSchema,
  createCohortSchema,
  orgAttendanceReportQuerySchema,
  SKILL_LABELS,
  STANDARD_SEAT_PRICE,
  type Language,
} from '@skillflex/shared'
import {
  conflict,
  currentUser,
  forbidden,
  notFound,
  requireRole,
} from '../../lib/auth.js'

function duplicate(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002'
}

const submittedOriginal = { attempt: 1, status: { in: ['submitted', 'in_review', 'reviewed'] } }

/**
 * College admin + platform admin surface.
 *
 * The accreditation dashboard is the thing a college actually pays for: it
 * turns a term of mentor feedback into NAAC/NBA-shaped aggregate evidence that
 * "soft-skills training happened and improved outcomes" — without a single
 * student video leaving the tenant.
 */
export async function orgRoutes(app: FastifyInstance) {
  /** Platform admin provisions a college. */
  app.post('/', { preHandler: requireRole('platform_admin') }, async (request, reply) => {
    const body = createOrgSchema.parse(request.body)
    const org = await administrativeWrite(request, async (tx) => {
      const created = await tx.organization.create({
        data: { name: body.name, slug: body.slug, state: body.state ?? null, city: body.city ?? null },
      })
      // The restricted role may use the database default but cannot set prices.
      await tx.subscription.create({
        data: { orgId: created.id, seats: body.seats, status: 'trial' },
      })
      return created
    }).catch((error: unknown) => {
      if (duplicate(error)) {
        throw conflict('That college code is taken', 'SLUG_TAKEN')
      }
      throw error
    })

    return reply.code(201).send({ id: org.id, slug: org.slug })
  })

  /** A college admin creates a cohort inside their own org. */
  app.post('/cohorts', { preHandler: requireRole('college_admin') }, async (request, reply) => {
    const orgId = await adminOrgId(request)
    const body = createCohortSchema.parse(request.body)

    const cohort = await administrativeWrite(request, tx => tx.cohort.create({
      data: { orgId, name: body.name, year: body.year },
    })).catch((error: unknown) => {
      if (duplicate(error)) throw conflict('This college already has a cohort with that name.', 'COHORT_EXISTS')
      throw error
    })
    return reply.code(201).send({ id: cohort.id })
  })

  /** Roster: students in the admin's college, with engagement at a glance. */
  app.get('/students', { preHandler: requireRole('college_admin') }, async (request) => {
    const orgId = await adminOrgId(request)

    const memberships = await prisma.orgMembership.findMany({
      where: { orgId, role: 'student', user: enrolledStudent(orgId) },
      include: {
        user: {
          select: {
            name: true, email: true,
            studentProfile: {
              include: {
                cohort: { select: { orgId: true, name: true } },
                submissions: { where: submittedOriginal, select: { status: true, feedback: { select: { id: true } } } },
                mentorAssignments: {
                  where: { endedAt: null, mentor: verifiedMentor },
                  include: { mentor: { include: { user: { select: { name: true } } } } },
                },
              },
            },
          },
        },
      },
    })

    return {
      students: memberships
        .filter((m) => m.user.studentProfile)
        .map((m) => {
          const sp = m.user.studentProfile!
          const reviewed = sp.submissions.filter(s => s.status === 'reviewed' && s.feedback).length
          const current = sp.mentorAssignments[0]
          return {
            studentId: sp.id,
            name: m.user.name,
            email: m.user.email,
            cohort: sp.cohort?.orgId === orgId ? sp.cohort.name : null,
            languages: readList(sp.preferredLanguages) as Language[],
            submissions: sp.submissions.length,
            reviewed,
            currentMentor: current?.mentor.user.name ?? null,
          }
        }),
    }
  })

  /**
   * The accreditation report. Aggregate-only — average rubric scores per skill
   * across the cohort, submission/review counts, mentor-switch reasons rolled
   * up. No names, no video, nothing that identifies a student's performance.
   */
  app.get('/report', { preHandler: requireRole('college_admin') }, async (request) => {
    const orgId = await adminOrgId(request)

    const studentIds = (
      await prisma.orgMembership.findMany({
        where: { orgId, role: 'student', user: enrolledStudent(orgId) },
        include: { user: { select: { studentProfile: true } } },
      })
    )
      .map((m) => m.user.studentProfile?.id)
      .filter((id): id is string => Boolean(id))

    const feedback = await prisma.feedback.findMany({
      where: { submission: { studentId: { in: studentIds } } },
      include: { submission: { include: { assignment: true } } },
    })

    // Roll rubric scores up by criterion key, carrying a human label.
    // Keep raw rubric units. A 4/5 and an 8/10 must not become an average of 6/5.
    const byKey = new Map<string, { key: string; max: number; label: string; sum: number; count: number }>()
    for (const { evaluation: f } of bestEvaluations(feedback)) {
      const scores = readRecord(f.rubricScores)
      const rubric = readObjectList<{ key: string; label: string; max: number }>(
        f.submission.assignment.rubric,
      )
      for (const [key, value] of Object.entries(scores)) {
        const criterion = rubric.find(c => c.key === key)
        if (!criterion || !(criterion.max > 0) || typeof value !== 'number') continue
        const { max } = criterion
        const group = JSON.stringify([key, max])
        const label = criterion.label ?? SKILL_LABELS[key as keyof typeof SKILL_LABELS] ?? key
        const bucket = byKey.get(group) ?? { key, max, label, sum: 0, count: 0 }
        bucket.sum += value
        bucket.count += 1
        byKey.set(group, bucket)
      }
    }

    const switchEvents = await prisma.mentorSwitchEvent.groupBy({
      by: ['reasonCode'],
      where: { studentId: { in: studentIds }, fromMentorId: { not: null } },
      _count: { reasonCode: true },
    })

    const totalSubmissions = await prisma.submission.count({
      where: { studentId: { in: studentIds }, ...submittedOriginal },
    })
    const totalReviewed = feedback.filter(f => f.submission.attempt === 1 && f.submission.status === 'reviewed').length

    /**
     * Live-lecture engagement, same aggregate-only rule as the rest of this
     * report. `attended` vs `registered` is the interesting pair — a TPO wants to
     * know whether the seats their college booked were actually used, and
     * `recordingsWatched` is what catches the cohort that turns up for none of
     * the lectures and watches all of them at 1am before placements.
     */
    const [registered, attended, recordingsWatched, recordingsCompleted] = await Promise.all([
      prisma.liveClassRegistration.count({ where: { studentId: { in: studentIds } } }),
      prisma.liveClassRegistration.count({
        where: { studentId: { in: studentIds }, attendedAt: { not: null } },
      }),
      prisma.liveClassRegistration.count({
        where: { studentId: { in: studentIds }, watchedSeconds: { gt: 0 } },
      }),
      prisma.liveClassRegistration.count({
        where: { studentId: { in: studentIds }, completedAt: { not: null } },
      }),
    ])

    return {
      cohortSize: studentIds.length,
      totalSubmissions,
      totalReviewed,
      reviewRate: totalSubmissions === 0 ? 0 : Number((totalReviewed / totalSubmissions).toFixed(2)),
      live: {
        registrations: registered,
        attended,
        attendanceRate: registered === 0 ? 0 : Number((attended / registered).toFixed(2)),
        recordingsWatched,
        recordingsCompleted,
      },
      skillAverages: [...byKey.values()].map(b => ({
        key: b.key,
        max: b.max,
        label: b.label,
        average: Number((b.sum / b.count).toFixed(2)),
        sampleSize: b.count,
      })),
      switchReasons: switchEvents.map((s) => ({
        reasonCode: s.reasonCode,
        count: s._count.reasonCode,
      })),
      note: 'Aggregate metrics only. No student video or identifiable performance data is included in this report.',
    }
  })

  /** Subscription/seat status for the admin's college. */
  app.get('/subscription', { preHandler: requireRole('college_admin') }, async (request) => {
    const orgId = await adminOrgId(request)
    const [org, subscription, used] = await Promise.all([
      prisma.organization.findUnique({ where: { id: orgId } }),
      prisma.subscription.findFirst({ where: { orgId }, orderBy: { startsAt: 'desc' } }),
      prisma.orgMembership.count({ where: { orgId, role: 'student' } }),
    ])
    if (!org) throw notFound('Organization not found')

    return {
      org: { id: org.id, name: org.name, slug: org.slug },
      seats: subscription?.seats ?? 0,
      seatsUsed: used,
      status: subscription?.status ?? 'none',
      standardPrice: STANDARD_SEAT_PRICE,
      recordedPricePerSeatPaise: subscription?.pricePerSeat ?? null,
    }
  })

  /**
   * Aggregate college attendance report, strictly scoped by current org membership.
   * Separates "Meeting link opened" from verified attendance decisions and
   * in-app four-minute activity summaries. Cancelled classes are excluded from
   * required attendance denominators and reported separately.
   */
  app.get('/attendance-report', { preHandler: requireRole('college_admin') }, async (request) => {
    const orgId = await adminOrgId(request)
    const query = orgAttendanceReportQuerySchema.parse(request.query ?? {})

    if (query.cohortId) {
      const cohort = await prisma.cohort.findFirst({
        where: { id: query.cohortId, orgId },
        select: { id: true },
      })
      if (!cohort) throw forbidden('Cohort does not belong to your college')
    }

    const fromDate = query.from ? new Date(`${query.from}T00:00:00.000Z`) : undefined
    const toDate = query.to ? new Date(`${query.to}T23:59:59.999Z`) : undefined
    const dateFilter =
      fromDate || toDate
        ? {
            ...(fromDate ? { gte: fromDate } : {}),
            ...(toDate ? { lte: toDate } : {}),
          }
        : undefined

    const memberships = await prisma.orgMembership.findMany({
      where: {
        orgId,
        role: 'student',
        user: {
          ...enrolledStudent(orgId),
          ...(query.cohortId ? { studentProfile: { cohortId: query.cohortId } } : {}),
        },
      },
      include: { user: { select: { studentProfile: { select: { id: true } } } } },
    })

    const studentIds = memberships
      .map((m) => m.user.studentProfile?.id)
      .filter((id): id is string => Boolean(id))

    const cohorts = await prisma.cohort.findMany({
      where: { orgId },
      orderBy: [{ year: 'desc' }, { name: 'asc' }],
      select: { id: true, name: true, year: true },
    })

    if (studentIds.length === 0) {
      return {
        cohortSize: 0,
        cohorts,
        range: { from: query.from ?? null, to: query.to ?? null },
        liveClasses: {
          registrations: 0,
          cancelledRegistrations: 0,
          meetingLinkOpened: 0,
          decisions: { pendingReview: 0, present: 0, absent: 0, excused: 0 },
        },
        inAppActivity: {
          sessionsFinalized: 0,
          expectedCheckpoints: 0,
          deliveredCheckpoints: 0,
          observedCheckpoints: 0,
          unconfirmedCheckpoints: 0,
        },
        note: 'Aggregate college totals only. Cancelled classes are excluded from required attendance.',
      }
    }

    const [registrations, cancelledRegistrations, summaries] = await Promise.all([
      prisma.liveClassRegistration.findMany({
        where: {
          studentId: { in: studentIds },
          liveClass: {
            status: { not: 'cancelled' },
            ...(dateFilter ? { scheduledAt: dateFilter } : {}),
          },
        },
        include: { attendanceDecision: { select: { state: true } } },
      }),
      prisma.liveClassRegistration.count({
        where: {
          studentId: { in: studentIds },
          liveClass: {
            status: 'cancelled',
            ...(dateFilter ? { scheduledAt: dateFilter } : {}),
          },
        },
      }),
      prisma.attendanceSummary.findMany({
        where: {
          session: {
            studentId: { in: studentIds },
            state: 'finalized',
            ...(dateFilter ? { effectiveStartAt: dateFilter } : {}),
          },
        },
        select: {
          expectedCount: true,
          deliveredCount: true,
          observedCount: true,
          unconfirmedCount: true,
        },
      }),
    ])

    let meetingLinkOpened = 0
    const decisions = { pendingReview: 0, present: 0, absent: 0, excused: 0 }
    for (const reg of registrations) {
      if (reg.attendedAt) meetingLinkOpened += 1
      const state = reg.attendanceDecision?.state ?? 'pending_review'
      if (state === 'present') decisions.present += 1
      else if (state === 'absent') decisions.absent += 1
      else if (state === 'excused') decisions.excused += 1
      else decisions.pendingReview += 1
    }

    let expectedCheckpoints = 0
    let deliveredCheckpoints = 0
    let observedCheckpoints = 0
    let unconfirmedCheckpoints = 0
    for (const s of summaries) {
      expectedCheckpoints += s.expectedCount
      deliveredCheckpoints += s.deliveredCount
      observedCheckpoints += s.observedCount
      unconfirmedCheckpoints += s.unconfirmedCount
    }

    return {
      cohortSize: studentIds.length,
      cohorts,
      range: { from: query.from ?? null, to: query.to ?? null },
      liveClasses: {
        registrations: registrations.length,
        cancelledRegistrations,
        meetingLinkOpened,
        decisions,
      },
      inAppActivity: {
        sessionsFinalized: summaries.length,
        expectedCheckpoints,
        deliveredCheckpoints,
        observedCheckpoints,
        unconfirmedCheckpoints,
      },
      note: 'Aggregate college totals only. Cancelled classes are excluded from required attendance.',
    }
  })
}

/**
 * Resolve the college_admin's org, refusing if they somehow admin none.
 * A college admin acts only within their own tenant — this is the boundary.
 */
async function adminOrgId(request: FastifyRequest): Promise<string> {
  const user = currentUser(request)
  const membership = await prisma.orgMembership.findFirst({
    where: { userId: user.sub, role: 'college_admin' },
  })
  if (!membership) throw forbidden('You do not administer any college')
  return membership.orgId
}
