import type { FastifyInstance } from 'fastify'
import { prisma } from '@skillflex/db'
import {
  createLiveClassSchema,
  createRecordedLectureSchema,
  liveClassSearchSchema,
  publishRecordingSchema,
  recordingProgressSchema,
  updateLiveClassSchema,
  mentorAttendanceQuerySchema,
  updateAttendanceDecisionSchema,
  effectiveLiveClassStatus,
  LIVE_CLASS_JOIN_GRACE_MINUTES,
} from '@skillflex/shared'
import { badRequest, conflict, currentMentorId, currentStudentId, currentUser, forbidden, notFound, requireRole } from '../../lib/auth.js'
import { expired } from '../../lib/media.js'
import { env } from '../../lib/env.js'
import { finalizeActivitySessionById, liveActivityEnd } from '../activity/service.js'

function isMissingTableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const anyErr = err as { code?: string; message?: string }
  return (
    anyErr.code === 'P2021' ||
    (typeof anyErr.message === 'string' &&
      (anyErr.message.includes('does not exist') || anyErr.message.includes('relation') || anyErr.message.includes('P2021')))
  )
}
import {
  joinability,
  lockAttendanceRegistration,
  lockClass,
  orgIdsForUser,
  ownedClass,
  register,
  saveProgress,
  serializeClass,
  serializeForMentor,
  visibilityFilter,
} from './service.js'

/** Everything a student-facing serializer needs in one place. */
const studentInclude = {
  mentor: { include: { user: { select: { name: true } } } },
  recordingMedia: true,
  _count: { select: { registrations: true } },
} as const

/** The contract's ceiling on durationMinutes. Used to bound "could still be running". */
const MAX_CLASS_MINUTES = 240

/**
 * Live lectures + the on-demand library they leave behind.
 *
 * The two halves are one module rather than two because they are one object at
 * different points in its life: a recording IS an ended lecture that has a media
 * asset attached. Splitting them would mean two tables and a sync problem.
 */
export async function liveRoutes(app: FastifyInstance) {
  // -------------------------------------------------------------------------
  // Student: browse + register + join
  // -------------------------------------------------------------------------

  /**
   * Upcoming and in-progress lectures the student can see.
   *
   * `ended` classes are filtered in JS rather than SQL because "ended" is partly
   * derived from the clock (see effectiveLiveClassStatus) — a class still stored
   * as `live` two days later is over, and no WHERE clause on `status` knows that.
   */
  app.get('/classes', { preHandler: requireRole('student') }, async (request) => {
    const user = currentUser(request)
    const studentId = currentStudentId(request)
    const filter = liveClassSearchSchema.parse(request.query ?? {})
    const orgIds = await orgIdsForUser(user.sub)

    try {
      const classes = await prisma.liveClass.findMany({
        where: {
          status: { in: ['scheduled', 'live'] },
          ...visibilityFilter(orgIds),
          ...(filter.language ? { language: filter.language } : {}),
          ...(filter.skill ? { skill: filter.skill } : {}),
        },
        include: studentInclude,
        orderBy: { scheduledAt: 'asc' },
      })

      const mine = await prisma.liveClassRegistration.findMany({
        where: { studentId, classId: { in: classes.map((c) => c.id) } },
      })
      const byClass = new Map(mine.map((r) => [r.classId, r]))

      const q = filter.q?.toLowerCase()
      const visible = classes
        .filter((c) => effectiveLiveClassStatus(c) !== 'ended')
        .filter((c) => {
          if (!q) return true
          const mentorName = c.mentor?.user?.name ?? ''
          return `${c.title} ${c.description ?? ''} ${mentorName}`.toLowerCase().includes(q)
        })
      return {
        classes: await Promise.all(visible.map((c) => serializeClass(c, byClass.get(c.id)))),
      }
    } catch (err) {
      if (isMissingTableError(err)) return { classes: [] }
      throw err
    }
  })

  /**
   * The student's next registered class. Small and cheap on purpose — the pet
   * companion polls it, so it must not be the /classes payload.
   */
  app.get('/next', { preHandler: requireRole('student') }, async (request) => {
    const studentId = currentStudentId(request)
    const orgIds = await orgIdsForUser(currentUser(request).sub)
    const floor = new Date(Date.now() - (MAX_CLASS_MINUTES + LIVE_CLASS_JOIN_GRACE_MINUTES) * 60_000)

    try {
      const registrations = await prisma.liveClassRegistration.findMany({
        where: {
          studentId,
          liveClass: { ...visibilityFilter(orgIds), status: { in: ['scheduled', 'live'] }, scheduledAt: { gte: floor } },
        },
        include: { liveClass: { include: studentInclude } },
        orderBy: { liveClass: { scheduledAt: 'asc' } },
        take: 5,
      })

      const next = registrations.find(
        (r) => effectiveLiveClassStatus(r.liveClass) !== 'ended',
      )
      return { class: next ? await serializeClass(next.liveClass, next) : null }
    } catch (err) {
      if (isMissingTableError(err)) return { class: null }
      throw err
    }
  })

  /** Everything the student registered for, upcoming and past. */
  app.get('/my-classes', { preHandler: requireRole('student') }, async (request) => {
    const studentId = currentStudentId(request)
    const orgIds = await orgIdsForUser(currentUser(request).sub)

    try {
      const registrations = await prisma.liveClassRegistration.findMany({
        where: { studentId, liveClass: visibilityFilter(orgIds) },
        include: { liveClass: { include: studentInclude } },
        orderBy: { liveClass: { scheduledAt: 'desc' } },
      })

      const serialized = await Promise.all(
        registrations.map((r) => serializeClass(r.liveClass, r)),
      )
      return {
        upcoming: serialized.filter((c) => c.status === 'scheduled' || c.status === 'live').reverse(),
        past: serialized.filter((c) => c.status === 'ended' || c.status === 'cancelled'),
      }
    } catch (err) {
      if (isMissingTableError(err)) return { upcoming: [], past: [] }
      throw err
    }
  })

  /**
   * The on-demand library: ended lectures with a published, ready recording.
   *
   * Open to every student who could see the class, registered or not — a
   * recording nobody can find is not a library. Registration is still created
   * lazily on first watch so progress has somewhere to live.
   */
  app.get('/recordings', { preHandler: requireRole('student') }, async (request) => {
    const user = currentUser(request)
    const studentId = currentStudentId(request)
    const filter = liveClassSearchSchema.parse(request.query ?? {})
    const orgIds = await orgIdsForUser(user.sub)

    try {
      const classes = await prisma.liveClass.findMany({
        where: {
          recordingPublishedAt: { not: null },
          recordingMedia: { status: 'ready', deletedAt: null },
          ...visibilityFilter(orgIds),
          ...(filter.language ? { language: filter.language } : {}),
          ...(filter.skill ? { skill: filter.skill } : {}),
        },
        include: studentInclude,
        orderBy: { recordingPublishedAt: 'desc' },
      })

      const mine = await prisma.liveClassRegistration.findMany({
        where: { studentId, classId: { in: classes.map((c) => c.id) } },
      })
      const byClass = new Map(mine.map((r) => [r.classId, r]))

      const q = filter.q?.toLowerCase()
      const visible = classes.filter((c) => {
        if (!q) return true
        const mentorName = c.mentor?.user?.name ?? ''
        return `${c.title} ${c.description ?? ''} ${mentorName}`.toLowerCase().includes(q)
      })
      return {
        recordings: await Promise.all(visible.map((c) => serializeClass(c, byClass.get(c.id)))),
      }
    } catch (err) {
      if (isMissingTableError(err)) return { recordings: [] }
      throw err
    }
  })

  /** One class — upcoming detail, or the recording page once it has ended. */
  app.get('/classes/:id', { preHandler: requireRole('student') }, async (request) => {
    const user = currentUser(request)
    const studentId = currentStudentId(request)
    const { id } = request.params as { id: string }
    const orgIds = await orgIdsForUser(user.sub)

    const cls = await prisma.liveClass.findFirst({
      where: { id, ...visibilityFilter(orgIds) },
      include: studentInclude,
    })
    if (!cls) throw notFound('Class not found')

    const registration = await prisma.liveClassRegistration.findUnique({
      where: { classId_studentId: { classId: id, studentId } },
    })

    return { class: await serializeClass(cls, registration) }
  })

  app.post('/classes/:id/register', { preHandler: requireRole('student') }, async (request) => {
    const user = currentUser(request)
    const studentId = currentStudentId(request)
    const { id } = request.params as { id: string }
    const orgIds = await orgIdsForUser(user.sub)

    await register(id, studentId, orgIds)
    return { ok: true }
  })

  /**
   * Give up a seat. Only before it starts — leaving a class you already attended
   * would erase the attendance record, which is the one thing a college is
   * buying evidence of.
   */
  app.delete('/classes/:id/register', { preHandler: requireRole('student') }, async (request) => {
    const studentId = currentStudentId(request)
    const { id } = request.params as { id: string }
    const orgIds = await orgIdsForUser(currentUser(request).sub)

    await prisma.$transaction(async (tx) => {
      await lockClass(tx, id)
      const registration = await tx.liveClassRegistration.findFirst({
        where: { classId: id, studentId, liveClass: visibilityFilter(orgIds) },
        include: { liveClass: true },
      })
      if (!registration) throw notFound('You are not registered for that class')
      if (registration.attendedAt) {
        throw conflict('You already attended this class', 'ALREADY_ATTENDED')
      }
      if (effectiveLiveClassStatus(registration.liveClass) !== 'scheduled') {
        throw conflict('Registration can only be withdrawn before class starts', 'REGISTRATION_CLOSED')
      }

      await tx.liveClassRegistration.delete({ where: { id: registration.id } })
    })
    return { ok: true }
  })

  /**
   * Enter the room. This is the only route that hands out joinUrl, and it marks
   * attendance in the same breath — the link and the record of using it should
   * never be able to disagree.
   */
  app.post('/classes/:id/join', { preHandler: requireRole('student') }, async (request) => {
    const user = currentUser(request)
    const studentId = currentStudentId(request)
    const { id } = request.params as { id: string }
    const orgIds = await orgIdsForUser(user.sub)

    return prisma.$transaction(async (tx) => {
      await lockClass(tx, id)
      const cls = await tx.liveClass.findFirst({ where: { id, ...visibilityFilter(orgIds) } })
      if (!cls) throw notFound('Class not found')

      const registration = await tx.liveClassRegistration.findUnique({
        where: { classId_studentId: { classId: id, studentId } },
      })
      if (!registration) throw forbidden('Register for this class first')

      const { canJoin, reason } = joinability(cls)
      if (!canJoin) throw conflict(reason ?? 'You cannot join this class yet', 'JOIN_CLOSED')

      if (cls.joinUrl && !registration.attendedAt) {
        await tx.liveClassRegistration.update({
          where: { id: registration.id },
          data: { attendedAt: new Date() },
        })
      }

      return { joinUrl: cls.joinUrl, isInApp: !cls.joinUrl }
    })
  })

  /**
   * Watch progress on a recording.
   *
   * Creates the registration row if the student is watching a class they never
   * signed up for — which is the normal path through the library.
   */
  app.post('/recordings/:id/progress', { preHandler: requireRole('student') }, async (request) => {
    const user = currentUser(request)
    const studentId = currentStudentId(request)
    const { id } = request.params as { id: string }
    const body = recordingProgressSchema.parse(request.body ?? {})
    const orgIds = await orgIdsForUser(user.sub)

    const updated = await saveProgress({
      classId: id,
      studentId,
      orgIds,
      watchedSeconds: body.watchedSeconds,
    })

    return {
      ok: true,
      watchedSeconds: updated.watchedSeconds,
      completedAt: updated.completedAt,
    }
  })

  // -------------------------------------------------------------------------
  // Mentor: schedule, run, publish
  // -------------------------------------------------------------------------

  /** The mentor's own classes, newest first. */
  app.get('/mentor/classes', { preHandler: requireRole('mentor') }, async (request) => {
    const mentorId = currentMentorId(request)

    try {
      const classes = await prisma.liveClass.findMany({
        where: { mentorId },
        include: { recordingMedia: true, _count: { select: { registrations: true } } },
        orderBy: { scheduledAt: 'desc' },
      })

      const serialized = await Promise.all(classes.map(serializeForMentor))
      return {
        upcoming: serialized.filter((c) => c.status === 'scheduled' || c.status === 'live').reverse(),
        past: serialized.filter((c) => c.status === 'ended' || c.status === 'cancelled'),
      }
    } catch (err) {
      if (isMissingTableError(err)) return { upcoming: [], past: [] }
      throw err
    }
  })

  /** Who signed up, and who actually turned up. */
  app.get('/mentor/classes/:id', { preHandler: requireRole('mentor') }, async (request) => {
    const mentorId = currentMentorId(request)
    const { id } = request.params as { id: string }
    const cls = await ownedClass(id, mentorId)

    const registrations = await prisma.liveClassRegistration.findMany({
      where: { classId: id },
      include: { student: { include: { user: { select: { name: true } }, cohort: true } } },
      orderBy: { registeredAt: 'asc' },
    })

    return {
      class: await serializeForMentor(cls),
      roster: registrations.map((r) => ({
        studentId: r.student.id,
        name: r.student.user.name,
        cohort: r.student.cohort?.name ?? null,
        registeredAt: r.registeredAt,
        attendedAt: r.attendedAt,
        watchedSeconds: r.watchedSeconds,
        completedAt: r.completedAt,
      })),
      attendedCount: registrations.filter((r) => r.attendedAt).length,
    }
  })

  /**
   * Directly upload / publish a recorded lecture.
   * Can be called as POST /live/recorded-lectures or POST /live/mentor/recordings.
   */
  const handleCreateRecordedLecture = async (request: any, reply: any) => {
    const mentorId = currentMentorId(request)
    const user = currentUser(request)
    const body = createRecordedLectureSchema.parse(request.body)

    const media = await prisma.mediaAsset.findUnique({ where: { id: body.mediaId } })
    if (!media || expired(media) || media.ownerUserId !== user.sub) throw notFound('Recording not found')
    if (media.kind !== 'lecture_recording') {
      throw badRequest('That media asset is not a lecture recording', 'WRONG_MEDIA_KIND')
    }
    if (media.status !== 'ready') {
      throw badRequest('That upload has not completed yet', 'MEDIA_NOT_READY')
    }

    const durationMinutes =
      body.durationMinutes ??
      (media.durationSeconds ? Math.max(1, Math.round(media.durationSeconds / 60)) : 45)

    const now = new Date()
    try {
      const cls = await prisma.liveClass.create({
        data: {
          mentorId,
          title: body.title,
          description: body.description ?? null,
          skill: body.skill ?? null,
          language: body.language,
          status: 'ended',
          scheduledAt: now,
          startedAt: now,
          endedAt: now,
          durationMinutes,
          capacity: 500,
          recordingMediaId: media.id,
          recordingPublishedAt: now,
        },
        include: { recordingMedia: true, _count: { select: { registrations: true } } },
      })

      return reply.code(201).send({
        ok: true,
        id: cls.id,
        class: await serializeForMentor(cls),
      })
    } catch (err) {
      if (isMissingTableError(err)) {
        throw badRequest(
          'Database table "live_classes" does not exist yet. Please run packages/db/prisma/add-live-classes.sql in your Supabase SQL Editor.',
          'DB_TABLE_MISSING',
        )
      }
      throw err
    }
  }

  app.post('/recorded-lectures', { preHandler: requireRole('mentor') }, handleCreateRecordedLecture)
  app.post('/mentor/recordings', { preHandler: requireRole('mentor') }, handleCreateRecordedLecture)

  app.post('/classes', { preHandler: requireRole('mentor') }, async (request, reply) => {
    const mentorId = currentMentorId(request)
    const body = createLiveClassSchema.parse(request.body)

    try {
      const cls = await prisma.liveClass.create({
        data: {
          mentorId,
          title: body.title,
          description: body.description ?? null,
          skill: body.skill ?? null,
          language: body.language,
          scheduledAt: body.scheduledAt,
          durationMinutes: body.durationMinutes,
          capacity: body.capacity,
          joinUrl: body.joinUrl ?? null,
        },
      })

      return reply.code(201).send({ id: cls.id })
    } catch (err) {
      if (isMissingTableError(err)) {
        throw badRequest(
          'Database table "live_classes" does not exist yet. Please run packages/db/prisma/add-live-classes.sql in your Supabase SQL Editor.',
          'DB_TABLE_MISSING',
        )
      }
      throw err
    }
  })

  app.patch('/classes/:id', { preHandler: requireRole('mentor') }, async (request) => {
    const mentorId = currentMentorId(request)
    const { id } = request.params as { id: string }
    const body = updateLiveClassSchema.parse(request.body ?? {})
    const cls = await ownedClass(id, mentorId)

    if (effectiveLiveClassStatus(cls) === 'ended') {
      throw conflict('That class has ended — edit its recording instead', 'CLASS_ENDED')
    }

    const updated = await prisma.liveClass.update({
      where: { id },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.skill !== undefined ? { skill: body.skill } : {}),
        ...(body.language !== undefined ? { language: body.language } : {}),
        ...(body.scheduledAt !== undefined ? { scheduledAt: body.scheduledAt } : {}),
        ...(body.durationMinutes !== undefined ? { durationMinutes: body.durationMinutes } : {}),
        ...(body.capacity !== undefined ? { capacity: body.capacity } : {}),
        ...(body.joinUrl !== undefined ? { joinUrl: body.joinUrl } : {}),
      },
    })

    return { ok: true, id: updated.id }
  })

  /** Open the room. This is what flips students from "waiting" to "join". */
  app.post('/classes/:id/start', { preHandler: requireRole('mentor') }, async (request) => {
    const mentorId = currentMentorId(request)
    const { id } = request.params as { id: string }
    return prisma.$transaction(async (tx) => {
      await lockClass(tx, id)
      const cls = await ownedClass(id, mentorId, tx)
      const status = effectiveLiveClassStatus(cls)
      if (status === 'cancelled') throw conflict('That class was cancelled', 'CLASS_CANCELLED')
      if (status === 'ended') throw conflict('That class has ended', 'CLASS_ENDED')

      if (cls.status !== 'live' || !cls.startedAt) {
        await tx.liveClass.update({
          where: { id },
          data: { status: 'live', startedAt: cls.startedAt ?? new Date() },
        })
      }
      return { ok: true, isInApp: !cls.joinUrl }
    })
  })

  /**
   * Close the room. Guarded the same way /start is: a cancelled lecture must not
   * be resurrectable as an ended one, or it reappears in "Been and gone" as
   * something that happened.
   *
   * `endedAt` is written once. Pressing End twice — which mentors do, because the
   * first tap has no visible effect until the list refetches — must not move the
   * timestamp the college's engagement data is built on.
   */
  app.post('/classes/:id/end', { preHandler: requireRole('mentor') }, async (request) => {
    const mentorId = currentMentorId(request)
    const { id } = request.params as { id: string }
    await prisma.$transaction(async (tx) => {
      await lockClass(tx, id)
      const cls = await ownedClass(id, mentorId, tx)
      if (cls.status === 'cancelled') throw conflict('That class was cancelled', 'CLASS_CANCELLED')

      if (cls.status !== 'ended' || !cls.endedAt) {
        await tx.liveClass.update({
          where: { id },
          data: { status: 'ended', endedAt: cls.endedAt ?? new Date() },
        })
      }
    })
    return { ok: true }
  })

  /**
   * Attach the recording and publish it in one step.
   *
   * Ending the class is implied: publishing a recording of a lecture the system
   * still thinks is running makes no sense, and requiring the mentor to press
   * two buttons in the right order is how recordings go missing.
   */
  app.post('/classes/:id/recording', { preHandler: requireRole('mentor') }, async (request) => {
    const mentorId = currentMentorId(request)
    const user = currentUser(request)
    const { id } = request.params as { id: string }
    const body = publishRecordingSchema.parse(request.body)
    await ownedClass(id, mentorId)

    const media = await prisma.mediaAsset.findUnique({ where: { id: body.mediaId } })
    if (!media || expired(media) || media.ownerUserId !== user.sub) throw notFound('Recording not found')
    if (media.kind !== 'lecture_recording') {
      throw badRequest('That media asset is not a lecture recording', 'WRONG_MEDIA_KIND')
    }
    if (media.status !== 'ready') {
      throw badRequest('That upload has not finished yet', 'MEDIA_NOT_READY')
    }

    await prisma.$transaction(async (tx) => {
      await lockClass(tx, id)
      const cls = await ownedClass(id, mentorId, tx)
      if (cls.status === 'cancelled') throw conflict('That class was cancelled', 'CLASS_CANCELLED')

      if (body.durationSeconds && !media.durationSeconds) {
        await tx.mediaAsset.updateMany({
          where: { id: media.id, durationSeconds: null },
          data: { durationSeconds: body.durationSeconds },
        })
      }

      const now = new Date()
      await tx.liveClass.update({
        where: { id },
        data: {
          recordingMediaId: media.id,
          recordingPublishedAt: now,
          status: 'ended',
          endedAt: cls.endedAt ?? now,
        },
      })
    })

    return { ok: true }
  })

  /** Unpublish — the class stays, the recording stops being listed. */
  app.delete('/classes/:id/recording', { preHandler: requireRole('mentor') }, async (request) => {
    const mentorId = currentMentorId(request)
    const { id } = request.params as { id: string }
    await ownedClass(id, mentorId)

    await prisma.liveClass.update({
      where: { id },
      data: { recordingMediaId: null, recordingPublishedAt: null },
    })
    return { ok: true }
  })

  /**
   * Cancel. Soft on purpose: registrations are left in place so the students who
   * had signed up can still see what happened to it, and so the cancellation is
   * visible in the college's engagement data rather than vanishing.
   */
  app.delete('/classes/:id', { preHandler: requireRole('mentor') }, async (request) => {
    const mentorId = currentMentorId(request)
    const { id } = request.params as { id: string }
    await ownedClass(id, mentorId)

    await prisma.liveClass.update({ where: { id }, data: { status: 'cancelled' } })
    return { ok: true }
  })

  /**
   * Mentor attendance roster & review for an owned live class.
   * Preserves `attendedAt` as "Meeting link opened" and surfaces four-minute
   * activity summaries plus formal review decisions separately.
   */
  app.get('/mentor/classes/:id/attendance', { preHandler: requireRole('mentor') }, async (request) => {
    const mentorId = currentMentorId(request)
    const { id } = request.params as { id: string }
    const query = mentorAttendanceQuerySchema.parse(request.query ?? {})
    const cls = await ownedClass(id, mentorId)

    if (cls.status === 'cancelled' ||
      Date.now() >= liveActivityEnd(cls).getTime() + env.ACTIVITY_RECEIPT_GRACE_SECONDS * 1000) {
      const unfinalized = await prisma.learningActivitySession.findMany({
        where: {
          classId: id,
          OR: [{ state: { in: ['open', 'finalizing'] } }, { state: 'cancelled', summary: null }],
        },
        select: { id: true },
        take: 100,
      })
      for (const s of unfinalized) {
        await finalizeActivitySessionById(s.id).catch(() => {})
      }
    }

    const registrations = await prisma.liveClassRegistration.findMany({
      where: { classId: id },
      include: {
        student: {
          include: {
            user: { select: { name: true } },
            cohort: { select: { name: true } },
          },
        },
        attendanceDecision: true,
      },
      orderBy: { registeredAt: 'asc' },
    })

    const sessions = await prisma.learningActivitySession.findMany({
      where: { classId: id },
      include: { summary: true },
    })
    const sessionByStudent = new Map(sessions.map((s) => [s.studentId, s]))

    const mapped = registrations.map((reg) => {
      const decision = reg.attendanceDecision
      const session = sessionByStudent.get(reg.studentId)
      const summary = session?.summary
      const decisionState = decision?.state ?? 'pending_review'
      const evidenceSource =
        decision?.evidenceSource ??
        (reg.attendedAt ? 'meeting_link_opened' : 'in_app_activity')

      return {
        registrationId: reg.id,
        studentId: reg.studentId,
        studentName: reg.student.user.name,
        cohort: reg.student.cohort?.name ?? null,
        registeredAt: reg.registeredAt.toISOString(),
        meetingLinkOpenedAt: reg.attendedAt ? reg.attendedAt.toISOString() : null,
        decisionState,
        evidenceSource,
        reasonCode: decision?.reasonCode ?? 'no_evidence',
        revision: decision?.revision ?? 1,
        decidedAt: decision?.decidedAt ? decision.decidedAt.toISOString() : null,
        activitySummary: summary
          ? {
              expectedCount: summary.expectedCount,
              deliveredCount: summary.deliveredCount,
              observedCount: summary.observedCount,
              unconfirmedCount: summary.unconfirmedCount,
              coverageReason: summary.coverageReason,
            }
          : null,
      }
    })

    const q = query.q?.trim().toLowerCase()
    const filtered = mapped.filter((row) => {
      if (query.state && row.decisionState !== query.state) return false
      if (q) {
        const hay = `${row.studentName} ${row.cohort ?? ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })

    const total = filtered.length
    const start = (query.page - 1) * query.pageSize
    const rows = filtered.slice(start, start + query.pageSize)

    return {
      class: {
        id: cls.id,
        title: cls.title,
        status: effectiveLiveClassStatus(cls),
        scheduledAt: cls.scheduledAt.toISOString(),
        startedAt: cls.startedAt ? cls.startedAt.toISOString() : null,
        endedAt: cls.endedAt ? cls.endedAt.toISOString() : null,
      },
      total,
      page: query.page,
      pageSize: query.pageSize,
      rows,
    }
  })

  /**
   * Mentor records or corrects an attendance decision for a student registration
   * in an owned class, using optimistic revision concurrency and an append-only audit trail.
   */
  app.patch(
    '/mentor/classes/:id/attendance/:registrationId',
    { preHandler: requireRole('mentor') },
    async (request) => {
      const mentorId = currentMentorId(request)
      const user = currentUser(request)
      const { id, registrationId } = request.params as { id: string; registrationId: string }
      const body = updateAttendanceDecisionSchema.parse(request.body)
      await ownedClass(id, mentorId)

      const now = new Date()

      const decision = await prisma.$transaction(async (tx) => {
        const reg = await lockAttendanceRegistration(tx, registrationId, id)
        if (!reg) throw notFound('Registration not found for this class')

        const existingRows = await tx.$queryRaw<
          Array<{
            id: string
            state: string
            revision: number
            lastIdempotencyKey: string | null
          }>
        >`
          SELECT id, state, revision, "lastIdempotencyKey"
          FROM public.attendance_decisions
          WHERE "registrationId" = ${registrationId}
          FOR UPDATE
        `
        const existing = existingRows[0]

        if (existing && existing.lastIdempotencyKey === body.idempotencyKey) {
          return tx.attendanceDecision.findUniqueOrThrow({ where: { id: existing.id } })
        }

        const currentRevision = existing?.revision ?? 1
        if (currentRevision !== body.expectedRevision) {
          throw conflict(
            'Attendance decision was updated by another reviewer. Refresh and try again.',
            'REVISION_CONFLICT',
          )
        }

        const nextRevision = currentRevision + 1

        const saved = existing
          ? await tx.attendanceDecision.update({
              where: { id: existing.id },
              data: {
                state: body.state,
                evidenceSource: 'mentor_review',
                reasonCode: body.reasonCode,
                revision: nextRevision,
                lastIdempotencyKey: body.idempotencyKey,
                reviewerUserId: user.sub,
                decidedAt: now,
              },
            })
          : await tx.attendanceDecision.create({
              data: {
                registrationId,
                classId: id,
                studentId: reg.studentId,
                state: body.state,
                evidenceSource: 'mentor_review',
                reasonCode: body.reasonCode,
                revision: nextRevision,
                lastIdempotencyKey: body.idempotencyKey,
                reviewerUserId: user.sub,
                decidedAt: now,
              },
            })

        await tx.attendanceDecisionAudit.create({
          data: {
            decisionId: saved.id,
            registrationId,
            previousState: existing?.state ?? null,
            newState: body.state,
            expectedRevision: body.expectedRevision,
            newRevision: nextRevision,
            evidenceSource: 'mentor_review',
            reasonCode: body.reasonCode,
            actorUserId: user.sub,
            idempotencyKey: body.idempotencyKey,
            note: body.note ?? null,
          },
        })

        return saved
      })

      return {
        decision: {
          id: decision.id,
          registrationId: decision.registrationId,
          state: decision.state,
          evidenceSource: decision.evidenceSource,
          reasonCode: decision.reasonCode,
          revision: decision.revision,
          decidedAt: decision.decidedAt ? decision.decidedAt.toISOString() : null,
        },
      }
    },
  )
}
