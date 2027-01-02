import { createHmac, timingSafeEqual } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { prisma } from '@skillflex/db'
import { effectiveLiveClassStatus } from '@skillflex/shared'
import { currentUser, forbidden, requireRole } from '../../lib/auth.js'
import { env } from '../../lib/env.js'
import { joinability, orgIdsForUser, visibilityFilter } from './service.js'

const challenge = z.object({
  studentPeer: z.string().uuid(),
  nonce: z.string().uuid(),
  proof: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).strict()

// PeerJS identifiers are public addresses, not authorization. Each endpoint
// chooses a fresh challenge and accepts only the opposite role's response.
export async function livePeerRoutes(app: FastifyInstance) {
  app.post('/classes/:id/peer', { preHandler: requireRole('mentor', 'student') }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const user = currentUser(request)
    const host = user.role === 'mentor'
    if (host ? !user.mentorId : !user.studentId) throw forbidden()
    const cls = await prisma.liveClass.findFirst({
      where: {
        id, status: 'live', joinUrl: null,
        ...(host ? { mentorId: user.mentorId! } : {
          ...visibilityFilter(await orgIdsForUser(user.sub)),
          registrations: { some: { studentId: user.studentId! } },
        }),
      },
    })
    if (!cls || effectiveLiveClassStatus(cls) !== 'live' || (!host && !joinability(cls).canJoin)) throw forbidden()
    reply.header('Cache-Control', 'no-store')
    if (request.body == null) return { ok: true }
    const { studentPeer, nonce, proof } = challenge.parse(request.body)
    const signer = proof ? (host ? 'student' : 'mentor') : user.role
    const mac = createHmac('sha256', env.JWT_SECRET)
      .update(JSON.stringify(['live-peer-v1', id, cls.startedAt, studentPeer, nonce, signer])).digest()
    if (!proof) return { proof: mac.toString('hex') }
    if (!timingSafeEqual(mac, Buffer.from(proof, 'hex'))) throw forbidden()
    return { ok: true }
  })
}
