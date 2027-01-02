import { publishedAssignment } from '../curriculum/visibility.js'
import { rubricPercent } from '../submissions/scoring.js'
import { lifecycle } from '../submissions/lifecycle.js'
import { administrativeWrite } from '../../lib/audit.js'
import type { FastifyInstance } from 'fastify'
import { type MediaAsset, prisma, readObjectList, readRecord } from '@skillflex/db'
import {
  SUPPORTED_LANGUAGES,
  createTrackSchema,
  createAssignmentSchema,
  type Language,
  type RubricCriterion,
} from '@skillflex/shared'
import { submissionPlayback } from '../media/access.js'
import { currentUser, currentStudentId, notFound, requireAuth, requireRole } from '../../lib/auth.js'
import { playableUrl, playbackTtl } from '../../lib/media.js'

/**
 * Curriculum read + authoring.
 *
 * Reads are language-aware: the client passes ?language=hi and gets the Hindi
 * asset for each lesson. Language is a first-class column on LessonAsset, not a
 * subtitle track, so "multilingual" survives contact with the data model.
 */
export async function curriculumRoutes(app: FastifyInstance) {
  /** Published tracks with their module/lesson tree. */
  app.get('/tracks', { preHandler: requireAuth }, async (request) => {
    const { language } = (request.query ?? {}) as { language?: Language }

    const tracks = await prisma.track.findMany({
      where: { isPublished: true },
      orderBy: { order: 'asc' },
      include: {
        modules: {
          orderBy: { order: 'asc' },
          include: {
            lessons: {
              orderBy: { order: 'asc' },
              // No `assignments` join. The only field it fed was a per-lesson
              // task count, and the lesson list is deliberately lectures-only
              // now — so this dropped a join across every lesson in the tree.
              include: { assets: { include: { media: true } } },
            },
          },
        },
      },
    })

    // Two async levels: pickAsset() signs a URL per lesson for signing providers,
    // so the nested maps have to await. Promise.all keeps the tree in order.
    return {
      tracks: await Promise.all(
        tracks.map(async (t) => ({
          id: t.id,
          slug: t.slug,
          title: t.title,
          description: t.description,
          modules: await Promise.all(
            t.modules.map(async (m) => ({
              id: m.id,
              title: m.title,
              summary: m.summary,
              lessons: await Promise.all(
                m.lessons.map(async (l) => ({
                  id: l.id,
                  title: l.title,
                  summary: l.summary,
                  durationSeconds: l.durationSeconds,
                  ...await pickAsset(l.assets, language),
                })),
              ),
            })),
          ),
        })),
      ),
    }
  })

  /** One lesson, resolved to a single language. */
  app.get('/lessons/:id', { preHandler: requireAuth }, async (request) => {
    const { id } = request.params as { id: string }
    const { language } = (request.query ?? {}) as { language?: Language }

    const lesson = await prisma.lesson.findUnique({
      where: { id },
      include: {
        module: { include: { track: true } },
        assets: { include: { media: true } },
        assignments: { where: { isPublished: true } },
      },
    })
    if (!lesson || (request.auth?.role === 'student' && !lesson.module.track.isPublished)) throw notFound('Lesson not found')

    /**
     * The caller's own submission state per assignment, so the lesson page can
     * link straight to the feedback it produced instead of being a dead end.
     *
     * A second query rather than a nested include: this route is `requireAuth`,
     * not student-only, so `studentId` can be undefined — and
     * `where: { studentId: undefined }` is not "no rows", it is "every row",
     * which would hand one student another's submission ids. Making the query
     * itself conditional removes that shape entirely.
     */
    const studentId = request.auth?.studentId
    const mine =
      studentId && lesson.assignments.length > 0
        ? await prisma.submission.findMany({
            where: { studentId, assignmentId: { in: lesson.assignments.map((a) => a.id) } },
            orderBy: { attempt: 'asc' },
            select: {
              attempt: true, legacyReview: true,
              id: true,
              assignmentId: true,
              status: true,
              feedback: { select: { id: true } },
            },
          })
        : []
    const byAssignment = new Map(mine.map((s) => [s.assignmentId, s]))

    return {
      id: lesson.id,
      title: lesson.title,
      summary: lesson.summary,
      durationSeconds: lesson.durationSeconds,
      track: { id: lesson.module.track.id, title: lesson.module.track.title },
      module: { id: lesson.module.id, title: lesson.module.title },
      ...await pickAsset(lesson.assets, language),
      assignments: lesson.assignments.map((a) => {
        const sub = byAssignment.get(a.id)
        return {
          id: a.id,
          title: a.title,
          brief: a.brief,
          maxDurationSeconds: a.maxDurationSeconds,
          rubric: readObjectList<RubricCriterion>(a.rubric),
          // Same shape as /my-week's per-assignment state, plus the feedback id
          // so the link can land on the right card rather than the whole list.
          ...lifecycle(sub),
          mySubmission: sub
            ? {
                id: sub.id,
                status: sub.status,
                hasFeedback: Boolean(sub.feedback),
                feedbackId: sub.feedback?.id ?? null,
              }
            : null,
        }
      }),
    }
  })

  /** A single assignment, plus this student's submission if any. */
  app.get('/assignments/:id', { preHandler: requireAuth }, async (request) => {
    const { id } = request.params as { id: string }
    const assignment = await prisma.assignment.findUnique({
      where: { id, ...(request.auth?.role === 'student' ? publishedAssignment : {}) },
      include: { lesson: true },
    })
    if (!assignment) throw notFound('Assignment not found')

    const attempts = request.auth?.studentId ? await prisma.submission.findMany({
      where: { assignmentId: id, studentId: request.auth.studentId },
      orderBy: { attempt: 'desc' },
      include: { media: true, feedback: { select: { id: true, rubricScores: true } } },
    }) : []
    const history = await Promise.all(attempts.map(async s => ({
      id: s.id, attempt: s.attempt, legacyReview: s.legacyReview,
      submittedAt: s.submittedAt, status: s.status, feedbackId: s.feedback?.id ?? null,
      hasFeedback: Boolean(s.feedback),
      score: s.status === 'reviewed' && s.feedback ? rubricPercent(assignment.rubric, s.feedback.rubricScores) : null,
      playbackUrl: await submissionPlayback(currentUser(request), s.media),
    })))
    const mine = history[0] ?? null
    const scores = history.flatMap(item => item.score === null ? [] : [item.score])
    const first = history.find(item => item.attempt === 1)?.score
    const second = history.find(item => item.attempt === 2)?.score

    return {
      ...lifecycle(attempts[0]), history,
      score: scores.length ? Math.max(...scores) : null,
      scoreChange: first != null && second != null ? second - first : null,
      id: assignment.id,
      title: assignment.title,
      brief: assignment.brief,
      maxDurationSeconds: assignment.maxDurationSeconds,
      rubric: readObjectList<RubricCriterion>(assignment.rubric),
      lesson: { id: assignment.lesson.id, title: assignment.lesson.title },
      mySubmission: mine,
    }
  })

  /**
   * The student's week: every published assignment with its submission state.
   * This is what the dashboard renders — one query, no N+1 from the client.
   */
  app.get('/my-week', { preHandler: requireRole('student') }, async (request) => {
    const studentId = currentStudentId(request)

    const assignments = await prisma.assignment.findMany({
      where: publishedAssignment,
      include: {
        lesson: { include: { module: { include: { track: true } } } },
        submissions: {
          where: { studentId },
          orderBy: { attempt: 'desc' },
          include: { feedback: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    })

    return {
      assignments: assignments.map((a) => {
        const sub = a.submissions[0]
        const best = a.submissions.flatMap(item => {
          if (item.status !== 'reviewed' || !item.feedback) return []
          const score = rubricPercent(a.rubric, item.feedback.rubricScores)
          return score === null ? [] : [{ score, attempt: item.attempt, rubricScores: item.feedback.rubricScores }]
        }).sort((left, right) => right.score - left.score || left.attempt - right.attempt)[0]
        return {
          id: a.id,
          title: a.title,
          brief: a.brief,
          maxDurationSeconds: a.maxDurationSeconds,
          lesson: { id: a.lesson.id, title: a.lesson.title },
          track: a.lesson.module.track.title,
          status: sub?.status ?? 'not_started',
          ...lifecycle(sub),
          completed: a.submissions.some(s => s.status === 'reviewed' && s.feedback),
          submissionId: sub?.id ?? null,
          hasFeedback: a.submissions.some(s => s.feedback),
          score: best?.score ?? null,
          rubricScores: best ? readRecord(best.rubricScores) : null,
        }
      }),
    }
  })

  // -------------------------------------------------------------------------
  // Authoring (platform_admin). Deliberately thin — content ops in v1 is a
  // seed script plus these endpoints, not a full CMS.
  // -------------------------------------------------------------------------

  app.post('/tracks', { preHandler: requireRole('platform_admin') }, async (request, reply) => {
    const body = createTrackSchema.parse(request.body)
    const track = await administrativeWrite(request, tx => tx.track.create({ data: body }))
    return reply.code(201).send({ id: track.id, slug: track.slug })
  })

  app.post('/assignments', { preHandler: requireRole('platform_admin') }, async (request, reply) => {
    const body = createAssignmentSchema.parse(request.body)
    const lesson = await prisma.lesson.findUnique({ where: { id: body.lessonId } })
    if (!lesson) throw notFound('Lesson not found')

    const assignment = await administrativeWrite(request, tx => tx.assignment.create({
      data: {
        lessonId: body.lessonId,
        title: body.title,
        brief: body.brief,
        rubric: body.rubric,
        maxDurationSeconds: body.maxDurationSeconds,
      },
    }))
    return reply.code(201).send({ id: assignment.id })
  })
}

// Only offer supported, signable lesson videos. Sign just the selected version.
// Keep the lesson's planned duration separate from the actual media duration.
async function pickAsset(
  assets: Array<{ language: string; media: MediaAsset | null }>,
  language?: Language,
) {
  const videos = new Map<Language, MediaAsset>()
  for (const lang of SUPPORTED_LANGUAGES) {
    const media = assets.find(a => a.language === lang)?.media
    if (media?.kind === 'lesson_video' && playbackTtl(media) > 0) videos.set(lang, media)
  }
  const order = new Set<Language>([language ?? 'hi', 'hi', 'en'])
  for (const lang of order) {
    const media = videos.get(lang)
    if (!media) continue
    const playbackUrl = await playableUrl(media)
    if (playbackUrl) {
      return {
        availableLanguages: [...videos.keys()],
        playbackLanguage: lang,
        playbackDurationSeconds: media.durationSeconds && media.durationSeconds > 0 ? media.durationSeconds : null,
        playbackUrl,
      }
    }
    videos.delete(lang)
  }
  return {
    availableLanguages: [...videos.keys()],
    playbackLanguage: null,
    playbackDurationSeconds: null,
    playbackUrl: null,
  }
}
