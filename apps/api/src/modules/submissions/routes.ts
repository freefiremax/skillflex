import { publishedAssignment } from '../curriculum/visibility.js'
import { lifecycle, uniqueConflict } from './lifecycle.js'
import type { FastifyInstance } from 'fastify'
import { prisma, readObjectList } from '@skillflex/db'
import { createSubmissionSchema, type RubricCriterion } from '@skillflex/shared'
import { badRequest, conflict, currentMentorId, currentStudentId, currentUser, forbidden, notFound, requireRole } from '../../lib/auth.js'
import { currentMentorFor } from '../mentorship/service.js'
import { expired } from '../../lib/media.js'
import { submissionPlayback } from '../media/access.js'

export async function submissionRoutes(app: FastifyInstance) {
  // The request names the intended attempt so a delayed retry cannot consume a resubmission.
  app.post('/', { preHandler: requireRole('student') }, async (request, reply) => {
    const studentId = currentStudentId(request)
    const body = createSubmissionSchema.parse(request.body)

    const media = await prisma.mediaAsset.findUnique({ where: { id: body.mediaId } })
    if (!media || expired(media) || media.kind !== 'submission_video' || media.ownerUserId !== currentUser(request).sub) {
      throw notFound('Media not found')
    }
    if (media.status !== 'ready') {
      throw badRequest('Your video is still processing — try again in a moment', 'MEDIA_NOT_READY')
    }

    const submission = await prisma.$transaction(async tx => {
      const assignment = await tx.assignment.findUnique({ where: { id: body.assignmentId, ...publishedAssignment } })
      if (!assignment) throw notFound('Assignment not found')
      const latest = await tx.submission.findFirst({
        where: { assignmentId: body.assignmentId, studentId },
        orderBy: { attempt: 'desc' },
        include: { feedback: { select: { id: true } } },
      })
      const { phase, nextAttempt } = lifecycle(latest)
      if (nextAttempt !== body.attempt) {
        if (phase === 'first_pending') throw conflict('Wait for your mentor’s feedback.', 'REVIEW_REQUIRED')
        if (phase === 'legacy_review') throw conflict('Your earlier submission needs review.', 'LEGACY_REVIEW')
        throw conflict('This attempt is already submitted.', 'ATTEMPT_LIMIT')
      }
      if (latest?.mediaId === media.id) throw conflict('Record a new video.', 'MEDIA_REUSED')
      return tx.submission.create({
        data: {
          assignmentId: assignment.id, studentId, mediaId: media.id, attempt: body.attempt,
          note: body.note ?? null, status: 'submitted', submittedAt: new Date(),
        },
      })
    }).catch(error => {
      if (uniqueConflict(error)) throw conflict('This attempt is already submitted.', 'ATTEMPT_LIMIT')
      throw error
    })

    return reply.code(201).send({
      attempt: submission.attempt,
      id: submission.id,
      status: submission.status,
      submittedAt: submission.submittedAt,
    })
  })

  /** The student's own submissions, newest first. */
  app.get('/mine', { preHandler: requireRole('student') }, async (request) => {
    const studentId = currentStudentId(request)
    const submissions = await prisma.submission.findMany({
      where: { studentId, assignment: publishedAssignment },
      include: {
        assignment: { include: { lesson: true } },
        media: true,
        feedback: true,
      },
      orderBy: { updatedAt: 'desc' },
    })

    return {
      submissions: await Promise.all(
        submissions.map(async (s) => ({
          id: s.id,
          attempt: s.attempt,
          legacyReview: s.legacyReview,
          status: s.status,
          submittedAt: s.submittedAt,
          assignment: { id: s.assignment.id, title: s.assignment.title },
          lesson: s.assignment.lesson.title,
          playbackUrl: await submissionPlayback(currentUser(request), s.media),
          hasFeedback: Boolean(s.feedback),
        })),
      ),
    }
  })

  /**
   * The mentor's review queue: submitted work from THEIR active students that
   * hasn't been reviewed yet. This is the mentor console's home screen.
   */
  app.get('/queue', { preHandler: requireRole('mentor') }, async (request) => {
    const mentorId = currentMentorId(request)

    const activeStudents = await prisma.mentorAssignment.findMany({
      where: { mentorId, endedAt: null },
      select: { studentId: true },
    })
    const studentIds = activeStudents.map((a) => a.studentId)

    const submissions = await prisma.submission.findMany({
      where: {
        studentId: { in: studentIds },
        status: { in: ['submitted', 'in_review'] },
        feedback: null,
        legacyReview: false,
      },
      include: {
        assignment: true,
        student: { include: { user: { select: { name: true } } } },
        media: true,
      },
      orderBy: { submittedAt: 'asc' },
    })

    return {
      queue: await Promise.all(
        submissions.map(async (s) => ({
          submissionId: s.id,
          attempt: s.attempt,
          legacyReview: s.legacyReview,
          status: s.status,
          submittedAt: s.submittedAt,
          student: s.student.user.name,
          assignment: s.assignment.title,
          playbackUrl: await submissionPlayback(currentUser(request), s.media),
        })),
      ),
    }
  })

  /**
   * One submission for review. A mentor may only open a submission from one of
   * their own active students; a student may only open their own.
   */
  app.get('/:id', { preHandler: requireRole('student', 'mentor') }, async (request) => {
    const { id } = request.params as { id: string }
    const submission = await prisma.submission.findUnique({
      where: { id, ...(request.auth?.role === 'student' ? { assignment: publishedAssignment } : {}) },
      include: {
        assignment: { include: { lesson: true } },
        student: { include: { user: { select: { name: true } } } },
        media: true,
        feedback: true,
      },
    })
    if (!submission) throw notFound('Submission not found')

    const auth = currentUser(request)
    if (auth.role === 'student') {
      if (submission.studentId !== auth.studentId) throw forbidden('Not your submission')
    } else {
      const current = await currentMentorFor(submission.studentId)
      if (current?.mentorId !== auth.mentorId) {
        throw forbidden('This student is not currently assigned to you')
      }
      // Opening it moves it into review so the queue reflects reality.
      if (submission.status === 'submitted') {
        await prisma.submission.updateMany({ where: { id, status: 'submitted', legacyReview: false }, data: { status: 'in_review' } })
      }
    }

    return {
      id: submission.id,
      status: submission.status,
      attempt: submission.attempt,
      legacyReview: submission.legacyReview,
      note: submission.note,
      submittedAt: submission.submittedAt,
      student: submission.student.user.name,
      assignment: {
        id: submission.assignment.id,
        title: submission.assignment.title,
        brief: submission.assignment.brief,
        rubric: readObjectList<RubricCriterion>(submission.assignment.rubric),
      },
      lesson: submission.assignment.lesson.title,
      playbackUrl: await submissionPlayback(currentUser(request), submission.media),
      feedback: submission.feedback
        ? {
            id: submission.feedback.id,
            freeform: submission.feedback.freeform,
            strengths: submission.feedback.strengths,
            nextStep: submission.feedback.nextStep,
          }
        : null,
    }
  })
}
