import { randomUUID } from 'node:crypto'
import { prisma } from '@skillflex/db'
import {
  ACTIVITY_FINALIZER_VERSION,
  ACTIVITY_NOTICE_VERSION,
  ACTIVITY_POLICY_VERSION,
  ACTIVITY_PROTOCOL_VERSION,
  effectiveLiveClassStatus,
  type ActivityCheckpointResult,
  type OpenActivitySessionInput,
  type SubmitCheckpointsInput,
} from '@skillflex/shared'
import { badRequest, conflict, forbidden, notFound } from '../../lib/auth.js'
import { env } from '../../lib/env.js'
import { joinability, lockAttendanceRegistration, lockClass, orgIdsForUser, visibilityFilter } from '../live/service.js'
import {
  computeExpectedSlots,
  computeFirstEligibleSlot,
  derivePhaseSeconds,
  evaluateSampleEligibility,
  type ActivityTimingConfig,
} from './timing.js'

export interface ActivityServiceDeps {
  clock?: () => Date
  timing?: ActivityTimingConfig
  phaseSecret?: string
  trackingEnabled?: boolean
  allowedCohortIds?: string[] | null
}

// Abandoned classes retain the existing attendance hard-close buffer.
export const LIVE_ACTIVITY_HARD_CLOSE_MINUTES = 60

export function liveActivityEnd(cls: { endedAt: Date | null; scheduledAt: Date; durationMinutes: number }) {
  return cls.endedAt ?? new Date(
    cls.scheduledAt.getTime() + (cls.durationMinutes + LIVE_ACTIVITY_HARD_CLOSE_MINUTES) * 60_000,
  )
}

function resolveTiming(deps?: ActivityServiceDeps): ActivityTimingConfig {
  return (
    deps?.timing ?? {
      intervalSeconds: env.ACTIVITY_INTERVAL_SECONDS,
      sampleLateToleranceSeconds: env.ACTIVITY_SAMPLE_LATE_TOLERANCE_SECONDS,
      receiptGraceSeconds: env.ACTIVITY_RECEIPT_GRACE_SECONDS,
      clockSkewSeconds: env.ACTIVITY_CLOCK_SKEW_SECONDS,
      lessonIdleTimeoutSeconds: env.ACTIVITY_LESSON_IDLE_TIMEOUT_SECONDS,
      lessonMaxDurationSeconds: env.ACTIVITY_LESSON_MAX_DURATION_SECONDS,
    }
  )
}

function resolveAllowedCohorts(deps?: ActivityServiceDeps): string[] | null {
  if (deps?.allowedCohortIds !== undefined) return deps.allowedCohortIds
  const raw = env.ACTIVITY_COHORT_IDS?.trim()
  if (!raw) return null
  const ids = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  return ids.length > 0 ? ids : null
}

function assertActivityEnabled(cohortId: string | null, deps?: ActivityServiceDeps) {
  const enabled = deps?.trackingEnabled ?? env.ACTIVITY_TRACKING_ENABLED
  if (!enabled) {
    throw forbidden('Activity tracking is not enabled in this environment')
  }
  const allowed = resolveAllowedCohorts(deps)
  if (allowed && (!cohortId || !allowed.includes(cohortId))) {
    throw forbidden('Activity tracking is not enabled for your cohort')
  }
}

function isUniqueConstraintError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: string }).code === 'P2002'
  )
}

function formatSessionSchedule(
  session: {
    id: string
    classId: string | null
    lessonId: string | null
    policyVersion: string
    phaseSeconds: number
    anchorAt: Date
    effectiveStartAt: Date
    effectiveEndAt: Date | null
    finalizeAfter: Date | null
    finalizedAt: Date | null
    state: string
  },
  now: Date,
  timing: ActivityTimingConfig,
) {
  return {
    sessionId: session.id,
    contextType: session.classId ? ('live_class' as const) : ('lesson' as const),
    classId: session.classId,
    lessonId: session.lessonId,
    protocolVersion: ACTIVITY_PROTOCOL_VERSION,
    policyVersion: session.policyVersion,
    noticeVersion: ACTIVITY_NOTICE_VERSION,
    state: session.state,
    serverNow: now.toISOString(),
    anchorAt: session.anchorAt.toISOString(),
    effectiveStartAt: session.effectiveStartAt.toISOString(),
    effectiveEndAt: session.effectiveEndAt ? session.effectiveEndAt.toISOString() : null,
    finalizeAfter: session.finalizeAfter ? session.finalizeAfter.toISOString() : null,
    finalizedAt: session.finalizedAt ? session.finalizedAt.toISOString() : null,
    intervalSeconds: timing.intervalSeconds,
    phaseSeconds: session.phaseSeconds,
    lateToleranceSeconds: timing.sampleLateToleranceSeconds,
    receiptGraceSeconds: timing.receiptGraceSeconds,
    firstEligibleSlot: computeFirstEligibleSlot(
      session.anchorAt,
      session.effectiveStartAt,
      timing.intervalSeconds,
    ),
  }
}

export async function openOrResumeActivitySession(
  userId: string,
  studentId: string,
  input: OpenActivitySessionInput,
  deps?: ActivityServiceDeps,
) {
  const clock = deps?.clock ?? (() => new Date())
  const now = clock()
  const timing = resolveTiming(deps)
  const phaseSecret = deps?.phaseSecret ?? env.ACTIVITY_PHASE_SECRET ?? env.JWT_SECRET

  const student = await prisma.studentProfile.findUnique({
    where: { id: studentId },
    include: { cohort: { select: { id: true, orgId: true } } },
  })
  if (!student) throw forbidden('Student profile not found')

  assertActivityEnabled(student.cohortId ?? null, deps)

  if (input.classId) {
    const classId = input.classId
    return prisma.$transaction(async (tx) => {
      await lockClass(tx, classId)
      const orgIds = await orgIdsForUser(userId, tx)
      const cls = await tx.liveClass.findFirst({ where: { id: classId, ...visibilityFilter(orgIds) } })
      if (!cls) throw notFound('Class not found')

      const registration = await tx.liveClassRegistration.findUnique({
        where: { classId_studentId: { classId, studentId } },
      })
      if (!registration) throw forbidden('Register for this class first')

      if (cls.joinUrl) throw conflict('Activity tracking is only available for in-app classes', 'EXTERNAL_CLASS')
      if (!joinability(cls).canJoin) throw conflict('Class is not currently live', 'CLASS_NOT_LIVE')

      const existing = await tx.learningActivitySession.findUnique({
        where: { studentId_classId: { studentId, classId } },
      })
      if (existing) return formatSessionSchedule(existing, now, timing)

      const anchorAt = cls.startedAt ?? cls.scheduledAt
      const phaseSeconds = derivePhaseSeconds(
        `${studentId}:class:${classId}:${anchorAt.toISOString()}`,
        timing.intervalSeconds,
        phaseSecret,
      )

      const created = await tx.learningActivitySession.create({
        data: {
          studentId,
          classId,
          orgId: cls.orgId ?? student.cohort?.orgId ?? null,
          policyVersion: ACTIVITY_POLICY_VERSION,
          phaseSeconds,
          anchorAt,
          openedAt: now,
          effectiveStartAt: now,
          state: 'open',
        },
      })
      return formatSessionSchedule(created, now, timing)
    })
  }

  // Lesson context
  const lessonId = input.lessonId!
  const lesson = await prisma.lesson.findUnique({
    where: { id: lessonId },
    include: { module: { include: { track: { select: { isPublished: true } } } } },
  })
  if (!lesson || !lesson.module.track.isPublished) {
    throw notFound('Lesson not found')
  }

  const existingOpen = await prisma.learningActivitySession.findFirst({
    where: {
      studentId,
      lessonId,
      state: { in: ['open', 'finalizing'] },
    },
    orderBy: { openedAt: 'desc' },
  })
  if (existingOpen) {
    return formatSessionSchedule(existingOpen, now, timing)
  }

  const anchorAt = now
  const finalizeAfter = new Date(now.getTime() + timing.lessonIdleTimeoutSeconds * 1000)
  const phaseSeconds = derivePhaseSeconds(
    `${studentId}:lesson:${lessonId}:${anchorAt.toISOString()}`,
    timing.intervalSeconds,
    phaseSecret,
  )

  try {
    const created = await prisma.learningActivitySession.create({
      data: {
        studentId,
        lessonId,
        orgId: student.cohort?.orgId ?? null,
        policyVersion: ACTIVITY_POLICY_VERSION,
        phaseSeconds,
        anchorAt,
        openedAt: now,
        effectiveStartAt: now,
        finalizeAfter,
        state: 'open',
      },
    })
    return formatSessionSchedule(created, now, timing)
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      const winner = await prisma.learningActivitySession.findFirst({
        where: {
          studentId,
          lessonId,
          state: { in: ['open', 'finalizing'] },
        },
        orderBy: { openedAt: 'desc' },
      })
      if (winner) return formatSessionSchedule(winner, now, timing)
    }
    throw err
  }
}

interface LockedSessionRow {
  id: string
  studentId: string
  classId: string | null
  lessonId: string | null
  phaseSeconds: number
  anchorAt: Date
  effectiveStartAt: Date
  effectiveEndAt: Date | null
  finalizeAfter: Date | null
  state: string
}

export async function submitActivityCheckpoints(
  studentId: string,
  sessionId: string,
  input: SubmitCheckpointsInput,
  deps?: ActivityServiceDeps,
) {
  const clock = deps?.clock ?? (() => new Date())
  const now = clock()
  const timing = resolveTiming(deps)

  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<LockedSessionRow[]>`
      SELECT id, "studentId", "classId", "lessonId", "phaseSeconds",
             "anchorAt", "effectiveStartAt", "effectiveEndAt", "finalizeAfter", state
      FROM public.learning_activity_sessions
      WHERE id = ${sessionId}
      FOR UPDATE
    `
    const session = rows[0]
    if (!session) throw notFound('Activity session not found')
    if (session.studentId !== studentId) throw forbidden('Not your activity session')
    const student = await tx.studentProfile.findUniqueOrThrow({
      where: { id: studentId },
      select: { cohortId: true, userId: true },
    })
    assertActivityEnabled(student.cohortId, deps)

    let effectiveEndAt = session.effectiveEndAt ? new Date(session.effectiveEndAt) : null
    let sessionState = session.state

    if (session.classId) {
      const orgIds = await orgIdsForUser(student.userId, tx)
      const cls = await tx.liveClass.findFirst({
        where: { id: session.classId, ...visibilityFilter(orgIds) },
        select: { status: true, endedAt: true, scheduledAt: true, durationMinutes: true, joinUrl: true },
      })
      if (!cls) throw notFound('Class not found')
      if (cls.joinUrl) throw conflict('Activity tracking is only available for in-app classes', 'EXTERNAL_CLASS')

      if (cls.status === 'cancelled') {
        // Reject new samples while the finalizer records cancellation and its summary.
        sessionState = 'cancelled'
      } else if (!effectiveEndAt && (sessionState === 'open' || sessionState === 'finalizing')) {
        const end = liveActivityEnd(cls)
        if (cls.endedAt || now >= end) {
          effectiveEndAt = end
          sessionState = 'finalizing'
          await tx.learningActivitySession.update({
            where: { id: session.id },
            data: {
              state: sessionState,
              effectiveEndAt,
              finalizeAfter: new Date(end.getTime() + timing.receiptGraceSeconds * 1000),
            },
          })
        }
      }
    } else if (session.lessonId) {
      const hardCap = new Date(
        new Date(session.effectiveStartAt).getTime() + timing.lessonMaxDurationSeconds * 1000,
      )
      if (!effectiveEndAt && now.getTime() >= hardCap.getTime()) {
        effectiveEndAt = hardCap
        await tx.learningActivitySession.update({
          where: { id: session.id },
          data: {
            effectiveEndAt: hardCap,
            finalizeAfter: new Date(hardCap.getTime() + timing.receiptGraceSeconds * 1000),
            state: sessionState === 'open' ? 'finalizing' : sessionState,
          },
        })
      }
    }

    const existingRows = await tx.activityCheckpoint.findMany({
      where: {
        sessionId: session.id,
        slotIndex: { in: input.samples.map((s) => s.slot) },
      },
      select: { slotIndex: true },
    })
    const existingSlots = new Set(existingRows.map((r) => r.slotIndex))

    const results: Array<{ slot: number; result: ActivityCheckpointResult }> = []
    let acceptedCount = 0

    for (const sample of input.samples) {
      if (existingSlots.has(sample.slot)) {
        results.push({ slot: sample.slot, result: 'duplicate' })
        continue
      }

      const evaluation = evaluateSampleEligibility({
        slot: sample.slot,
        sampledAt: new Date(sample.sampledAt),
        now,
        anchorAt: new Date(session.anchorAt),
        effectiveStartAt: new Date(session.effectiveStartAt),
        effectiveEndAt,
        phaseSeconds: session.phaseSeconds,
        sessionState,
        timing,
      })

      if (evaluation !== 'accepted') {
        results.push({ slot: sample.slot, result: evaluation })
        continue
      }

      const inserted = await tx.$queryRaw<Array<{ slotIndex: number }>>`
        INSERT INTO public.activity_checkpoints ("sessionId", "slotIndex", signal, evidence, "receivedAt")
        VALUES (${session.id}, ${sample.slot}, ${sample.signal}, ${sample.evidence ?? null}, ${now})
        ON CONFLICT ("sessionId", "slotIndex") DO NOTHING
        RETURNING "slotIndex"
      `

      if (inserted.length > 0) {
        existingSlots.add(sample.slot)
        acceptedCount += 1
        results.push({ slot: sample.slot, result: 'accepted' })
      } else {
        results.push({ slot: sample.slot, result: 'duplicate' })
      }
    }

    if (acceptedCount > 0) {
      const nextFinalizeAfter =
        session.lessonId && sessionState === 'open' && !effectiveEndAt
          ? new Date(
              Math.min(
                now.getTime() + timing.lessonIdleTimeoutSeconds * 1000,
                new Date(session.effectiveStartAt).getTime() +
                  timing.lessonMaxDurationSeconds * 1000,
              ),
            )
          : undefined

      await tx.learningActivitySession.update({
        where: { id: session.id },
        data: {
          lastAcceptedAt: now,
          ...(nextFinalizeAfter ? { finalizeAfter: nextFinalizeAfter } : {}),
        },
      })

      if (session.classId) {
        await syncAutomaticClassAttendance(
          tx,
          session.classId,
          session.studentId,
          'present',
          'observed_participation',
          now,
          'Automatic attendance from in-app 4-minute checkpoint',
        )
      }
    }

    return {
      sessionId: session.id,
      serverNow: now.toISOString(),
      results,
    }
  })
}

export async function getActivitySessionStatus(
  studentId: string,
  sessionId: string,
  deps?: ActivityServiceDeps,
) {
  const clock = deps?.clock ?? (() => new Date())
  const now = clock()
  const timing = resolveTiming(deps)

  const session = await prisma.learningActivitySession.findUnique({
    where: { id: sessionId },
    include: {
      summary: true,
      checkpoints: {
        orderBy: { slotIndex: 'asc' },
        select: { slotIndex: true, signal: true, evidence: true, receivedAt: true },
      },
    },
  })
  if (!session) throw notFound('Activity session not found')
  if (session.studentId !== studentId) throw forbidden('Not your activity session')

  const schedule = formatSessionSchedule(session, now, timing)

  if (session.summary) {
    return {
      ...schedule,
      summary: {
        expectedCount: session.summary.expectedCount,
        deliveredCount: session.summary.deliveredCount,
        observedCount: session.summary.observedCount,
        unconfirmedCount: session.summary.unconfirmedCount,
        coverageReason: session.summary.coverageReason,
        finalizedAt: session.summary.finalizedAt.toISOString(),
      },
      checkpoints: session.checkpoints.map((c) => ({
        slot: c.slotIndex,
        signal: c.signal,
        evidence: c.evidence,
        receivedAt: c.receivedAt.toISOString(),
      })),
    }
  }

  const endForEstimate = session.effectiveEndAt ?? now
  const { firstSlot, lastSlotExclusive, expectedCount } = computeExpectedSlots(
    session.anchorAt,
    session.effectiveStartAt,
    endForEstimate,
    timing.intervalSeconds,
  )
  const eligibleCheckpoints = session.checkpoints.filter(
    (c) => c.slotIndex >= firstSlot && c.slotIndex < lastSlotExclusive,
  )
  const observedCount = eligibleCheckpoints.filter((c) => c.signal === 'activity').length
  const deliveredCount = eligibleCheckpoints.length

  return {
    ...schedule,
    summary: null,
    provisional: {
      expectedCount,
      deliveredCount,
      observedCount,
      unconfirmedCount: Math.max(0, expectedCount - deliveredCount),
    },
    checkpoints: session.checkpoints.map((c) => ({
      slot: c.slotIndex,
      signal: c.signal,
      evidence: c.evidence,
      receivedAt: c.receivedAt.toISOString(),
    })),
  }
}

export async function finishLessonActivitySession(
  studentId: string,
  sessionId: string,
  deps?: ActivityServiceDeps,
) {
  const clock = deps?.clock ?? (() => new Date())
  const now = clock()
  const timing = resolveTiming(deps)

  await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<LockedSessionRow[]>`
      SELECT id, "studentId", "classId", "lessonId", "phaseSeconds",
             "anchorAt", "effectiveStartAt", "effectiveEndAt", "finalizeAfter", state
      FROM public.learning_activity_sessions
      WHERE id = ${sessionId}
      FOR UPDATE
    `
    const session = rows[0]
    if (!session) throw notFound('Activity session not found')
    if (session.studentId !== studentId) throw forbidden('Not your activity session')
    if (!session.lessonId) {
      throw badRequest('Only lesson sessions can be finished by the student', 'NOT_LESSON_SESSION')
    }

    if (session.state === 'open') {
      const effectiveEndAt = session.effectiveEndAt ?? now
      const finalizeAfter = new Date(
        effectiveEndAt.getTime() + timing.receiptGraceSeconds * 1000,
      )
      await tx.learningActivitySession.update({
        where: { id: session.id },
        data: {
          effectiveEndAt,
          finalizeAfter,
          state: 'finalizing',
        },
      })
    }
  })

  return getActivitySessionStatus(studentId, sessionId, deps)
}

/**
 * Finalize one activity session inside a transaction using the same row lock
 * (`FOR UPDATE`) as checkpoint submission so late writers either commit before
 * the lock or see `finalized` / `cancelled`.
 */
export async function finalizeActivitySessionById(
  sessionId: string,
  deps?: ActivityServiceDeps,
) {
  const clock = deps?.clock ?? (() => new Date())
  const now = clock()
  const timing = resolveTiming(deps)

  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<
      Array<
        LockedSessionRow & {
          policyVersion: string
          lastAcceptedAt: Date | null
        }
      >
    >`
      SELECT id, "studentId", "classId", "lessonId", "policyVersion", "phaseSeconds",
             "anchorAt", "effectiveStartAt", "lastAcceptedAt", "effectiveEndAt",
             "finalizeAfter", state
      FROM public.learning_activity_sessions
      WHERE id = ${sessionId}
      FOR UPDATE
    `
    const session = rows[0]
    if (!session) return null
    if ((session.state === 'finalized' || session.state === 'cancelled') &&
      await tx.attendanceSummary.findUnique({ where: { sessionId }, select: { sessionId: true } })) {
      return null
    }

    let effectiveEndAt = session.effectiveEndAt ? new Date(session.effectiveEndAt) : null
    let coverageReason = 'ok'
    let nextState: 'finalized' | 'cancelled' = 'finalized'

    if (session.classId) {
      const cls = await tx.liveClass.findUnique({
        where: { id: session.classId },
        select: { status: true, endedAt: true, scheduledAt: true, durationMinutes: true },
      })
      if (!cls || cls.status === 'cancelled') {
        nextState = 'cancelled'
        coverageReason = 'cancelled'
        effectiveEndAt = effectiveEndAt ?? now
      } else {
        effectiveEndAt = effectiveEndAt ?? liveActivityEnd(cls)
        if (now.getTime() < effectiveEndAt.getTime() + timing.receiptGraceSeconds * 1000) return null
      }
    } else if (session.lessonId) {
      if (!effectiveEndAt) {
        const lastActivity = session.lastAcceptedAt
          ? new Date(session.lastAcceptedAt)
          : new Date(session.effectiveStartAt)
        const idleClose = new Date(
          lastActivity.getTime() + timing.lessonIdleTimeoutSeconds * 1000,
        )
        const hardCap = new Date(
          new Date(session.effectiveStartAt).getTime() + timing.lessonMaxDurationSeconds * 1000,
        )
        effectiveEndAt = idleClose.getTime() <= hardCap.getTime() ? idleClose : hardCap
        coverageReason = 'timeout'
      } else {
        coverageReason = 'finished'
      }
    }

    const finalEnd = effectiveEndAt ?? now
    const { firstSlot, lastSlotExclusive, expectedCount } =
      nextState === 'cancelled'
        ? { firstSlot: 0, lastSlotExclusive: 0, expectedCount: 0 }
        : computeExpectedSlots(
            new Date(session.anchorAt),
            new Date(session.effectiveStartAt),
            finalEnd,
            timing.intervalSeconds,
          )

    if (expectedCount === 0 && coverageReason === 'ok') {
      coverageReason = 'insufficient_observation'
    }

    const checkpoints =
      nextState === 'cancelled' || expectedCount === 0
        ? []
        : await tx.activityCheckpoint.findMany({
            where: {
              sessionId: session.id,
              slotIndex: { gte: firstSlot, lt: lastSlotExclusive },
            },
            select: { signal: true },
          })

    const observedCount = checkpoints.filter((c) => c.signal === 'activity').length
    const deliveredCount = checkpoints.length
    const unconfirmedCount = Math.max(0, expectedCount - deliveredCount)

    await tx.learningActivitySession.update({
      where: { id: session.id },
      data: {
        effectiveEndAt: finalEnd,
        finalizedAt: now,
        state: nextState,
      },
    })

    const summary = await tx.attendanceSummary.upsert({
      where: { sessionId: session.id },
      create: {
        id: randomUUID(),
        sessionId: session.id,
        expectedCount,
        deliveredCount,
        observedCount,
        unconfirmedCount,
        intervalSeconds: timing.intervalSeconds,
        policyVersion: session.policyVersion,
        coverageReason,
        finalizerVersion: ACTIVITY_FINALIZER_VERSION,
        finalizedAt: now,
      },
      update: {
        expectedCount,
        deliveredCount,
        observedCount,
        unconfirmedCount,
        intervalSeconds: timing.intervalSeconds,
        policyVersion: session.policyVersion,
        coverageReason,
        finalizerVersion: ACTIVITY_FINALIZER_VERSION,
        finalizedAt: now,
      },
    })

    if (session.classId && nextState !== 'cancelled' && expectedCount > 0) {
      const autoState = deliveredCount / expectedCount >= 0.5 ? 'present' : 'absent'
      const autoReason = autoState === 'present' ? 'observed_participation' : 'no_evidence'
      await syncAutomaticClassAttendance(
        tx,
        session.classId,
        session.studentId,
        autoState,
        autoReason,
        now,
        `Automatic attendance at finalization (${deliveredCount}/${expectedCount} checks)`,
      )
    }

    return { sessionId: session.id, state: nextState, summary }
  })
}

async function syncAutomaticClassAttendance(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  classId: string,
  studentId: string,
  nextState: 'present' | 'absent',
  reasonCode: 'observed_participation' | 'no_evidence',
  now: Date,
  note: string,
) {
  const reg = await tx.liveClassRegistration.findUnique({
    where: { classId_studentId: { classId, studentId } },
    select: { id: true },
  })
  if (!reg || !(await lockAttendanceRegistration(tx, reg.id, classId))) return

  const existing = await tx.attendanceDecision.findUnique({
    where: { registrationId: reg.id },
  })
  // Never overwrite a human mentor's manual review decision.
  if (existing?.evidenceSource === 'mentor_review') return
  if (existing && existing.state === nextState && existing.reasonCode === reasonCode) return

  const expectedRevision = existing?.revision ?? 1
  const nextRevision = expectedRevision + 1

  const saved = existing
    ? await tx.attendanceDecision.update({
        where: { id: existing.id },
        data: {
          state: nextState,
          evidenceSource: 'in_app_activity',
          reasonCode,
          revision: nextRevision,
          decidedAt: now,
        },
      })
    : await tx.attendanceDecision.create({
        data: {
          registrationId: reg.id,
          classId,
          studentId,
          state: nextState,
          evidenceSource: 'in_app_activity',
          reasonCode,
          revision: nextRevision,
          decidedAt: now,
        },
      })

  await tx.attendanceDecisionAudit.create({
    data: {
      decisionId: saved.id,
      registrationId: reg.id,
      previousState: existing?.state ?? null,
      newState: nextState,
      expectedRevision,
      newRevision: nextRevision,
      evidenceSource: 'in_app_activity',
      reasonCode,
      providerName: 'system_auto',
      note,
    },
  })
}

function toIstDayKey(date: Date): string {
  const istMs = date.getTime() + 330 * 60_000
  return new Date(istMs).toISOString().slice(0, 10)
}

export async function getStudentStreakAndAttendance(studentId: string) {
  const [checkpoints, presentDecisions, submissions, battles, drills, registrations, sessions] =
    await Promise.all([
      prisma.activityCheckpoint.findMany({
        where: { session: { studentId } },
        select: { receivedAt: true },
        orderBy: { receivedAt: 'desc' },
        take: 1000,
      }),
      prisma.attendanceDecision.findMany({
        where: { studentId, state: 'present' },
        select: { decidedAt: true, updatedAt: true },
      }),
      prisma.submission.findMany({
        where: { studentId },
        select: { submittedAt: true },
        orderBy: { submittedAt: 'desc' },
        take: 365,
      }),
      prisma.battleAttempt.findMany({
        where: { studentId },
        select: { createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 365,
      }),
      prisma.pronunciationAttempt.findMany({
        where: { studentId },
        select: { createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 365,
      }),
      prisma.liveClassRegistration.findMany({
        where: { studentId },
        include: {
          liveClass: {
            select: {
              id: true,
              title: true,
              status: true,
              scheduledAt: true,
              durationMinutes: true,
              joinUrl: true,
            },
          },
          attendanceDecision: true,
        },
        orderBy: { liveClass: { scheduledAt: 'desc' } },
        take: 100,
      }),
      prisma.learningActivitySession.findMany({
        where: { studentId, classId: { not: null } },
        include: { summary: true },
      }),
    ])

  const daySet = new Set<string>()
  for (const c of checkpoints) daySet.add(toIstDayKey(c.receivedAt))
  for (const d of presentDecisions) daySet.add(toIstDayKey(d.decidedAt ?? d.updatedAt))
  for (const s of submissions) {
    if (s.submittedAt) daySet.add(toIstDayKey(s.submittedAt))
  }
  for (const b of battles) daySet.add(toIstDayKey(b.createdAt))
  for (const p of drills) daySet.add(toIstDayKey(p.createdAt))

  const sortedDays = [...daySet].sort()
  const now = new Date()
  const todayKey = toIstDayKey(now)
  const yesterdayKey = toIstDayKey(new Date(now.getTime() - 24 * 60 * 60_000))
  const activeToday = daySet.has(todayKey)

  let longestDays = 0
  let run = 0
  let prevTime: number | null = null
  for (const key of sortedDays) {
    const t = new Date(`${key}T00:00:00.000Z`).getTime()
    if (prevTime !== null && t - prevTime === 24 * 60 * 60_000) {
      run += 1
    } else {
      run = 1
    }
    if (run > longestDays) longestDays = run
    prevTime = t
  }

  let currentDays = 0
  let cursorKey = activeToday ? todayKey : daySet.has(yesterdayKey) ? yesterdayKey : null
  while (cursorKey && daySet.has(cursorKey)) {
    currentDays += 1
    const prevMs = new Date(`${cursorKey}T00:00:00.000Z`).getTime() - 24 * 60 * 60_000
    cursorKey = new Date(prevMs).toISOString().slice(0, 10)
  }

  const last7Days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now.getTime() - (6 - i) * 24 * 60 * 60_000)
    const key = toIstDayKey(d)
    return { date: key, active: daySet.has(key) }
  })

  const sessionByClass = new Map(sessions.map((s) => [s.classId, s]))

  const lectureAttendance = registrations.map((reg) => {
    const session = sessionByClass.get(reg.classId)
    const summary = session?.summary
    const decision = reg.attendanceDecision
    return {
      classId: reg.liveClass.id,
      title: reg.liveClass.title,
      classStatus: effectiveLiveClassStatus(reg.liveClass),
      scheduledAt: reg.liveClass.scheduledAt.toISOString(),
      durationMinutes: reg.liveClass.durationMinutes,
      isInApp: !reg.liveClass.joinUrl,
      meetingLinkOpenedAt: reg.attendedAt ? reg.attendedAt.toISOString() : null,
      decisionState: decision?.state ?? 'pending_review',
      evidenceSource:
        decision?.evidenceSource ??
        (reg.attendedAt ? 'meeting_link_opened' : 'in_app_activity'),
      reasonCode: decision?.reasonCode ?? 'no_evidence',
      decidedAt: decision?.decidedAt ? decision.decidedAt.toISOString() : null,
      activitySummary: summary
        ? {
            expectedCount: summary.expectedCount,
            deliveredCount: summary.deliveredCount,
            observedCount: summary.observedCount,
            unconfirmedCount: summary.unconfirmedCount,
          }
        : null,
    }
  })

  return {
    streak: {
      currentDays,
      longestDays,
      activeToday,
      totalActiveDays: daySet.size,
      last7Days,
    },
    lectureAttendance,
  }
}
