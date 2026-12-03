import type { FastifyInstance } from 'fastify'
import {
  ACTIVITY_MAX_PAYLOAD_BYTES,
  openActivitySessionSchema,
  submitCheckpointsSchema,
} from '@skillflex/shared'
import { currentStudentId, currentUser, requireRole } from '../../lib/auth.js'
import {
  finishLessonActivitySession,
  getActivitySessionStatus,
  getStudentStreakAndAttendance,
  openOrResumeActivitySession,
  submitActivityCheckpoints,
} from './service.js'

export async function activityRoutes(app: FastifyInstance) {
  app.get('/me', { preHandler: requireRole('student') }, async (request) => {
    const studentId = currentStudentId(request)
    return getStudentStreakAndAttendance(studentId)
  })

  app.post(
    '/sessions',
    {
      preHandler: requireRole('student'),
      bodyLimit: ACTIVITY_MAX_PAYLOAD_BYTES,
    },
    async (request) => {
      const user = currentUser(request)
      const studentId = currentStudentId(request)
      const body = openActivitySessionSchema.parse(request.body)
      return openOrResumeActivitySession(user.sub, studentId, body)
    },
  )

  app.post(
    '/sessions/:id/checkpoints',
    {
      preHandler: requireRole('student'),
      bodyLimit: ACTIVITY_MAX_PAYLOAD_BYTES,
    },
    async (request) => {
      const studentId = currentStudentId(request)
      const { id } = request.params as { id: string }
      const body = submitCheckpointsSchema.parse(request.body)
      return submitActivityCheckpoints(studentId, id, body)
    },
  )

  app.get(
    '/sessions/:id',
    { preHandler: requireRole('student') },
    async (request) => {
      const studentId = currentStudentId(request)
      const { id } = request.params as { id: string }
      return getActivitySessionStatus(studentId, id)
    },
  )

  app.post(
    '/sessions/:id/finish',
    {
      preHandler: requireRole('student'),
      bodyLimit: ACTIVITY_MAX_PAYLOAD_BYTES,
    },
    async (request) => {
      const studentId = currentStudentId(request)
      const { id } = request.params as { id: string }
      return finishLessonActivitySession(studentId, id)
    },
  )
}
