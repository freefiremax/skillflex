import type { FastifyInstance } from 'fastify'
import { prisma } from '@skillflex/db'
import { sendSupportMessageSchema } from '@skillflex/shared'
import { HttpError, conflict, currentUser, requireAuth } from '../../lib/auth.js'
import { uniqueConflict } from '../submissions/lifecycle.js'
import { supportEngine, type SupportTurn } from './engine.js'

const HISTORY_LIMIT = 50
const RATE_LIMIT = 30
const RATE_WINDOW_MS = 60 * 60 * 1000

const response = (answer: string | null) => ({
  reply: answer, engine: supportEngine.name, saved: true,
})

export async function supportRoutes(app: FastifyInstance) {
  app.get('/history', { preHandler: requireAuth }, async request => {
    const { sub: userId } = currentUser(request)
    const rows = await prisma.supportMessage.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: HISTORY_LIMIT,
      select: { id: true, sender: true, body: true, createdAt: true },
    })
    return {
      messages: rows.reverse().map(m => ({
        id: m.id, sender: m.sender === 'user' ? 'user' : 'bot',
        body: m.body, at: m.createdAt,
      })),
      engine: supportEngine.name,
    }
  })

  app.post('/chat', { preHandler: requireAuth }, async (request, reply) => {
    const { sub: userId } = currentUser(request)
    const { message, requestId = crypto.randomUUID() } = sendSupportMessageSchema.parse(request.body)
    const turn = await prisma.$transaction(async tx => {
      // Serialize admission for this user's rate budget and idempotency key.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 8742))`
      const existing = await tx.supportMessage.findFirst({
        where: { userId, requestId, sender: 'user' },
      })
      if (existing) {
        if (existing.body !== message) throw conflict('This retry belongs to a different message.', 'SUPPORT_RETRY_CONFLICT')
        return { created: false }
      }

      const count = await tx.supportMessage.count({
        where: { userId, sender: 'user', createdAt: { gte: new Date(Date.now() - RATE_WINDOW_MS) } },
      })
      if (count >= RATE_LIMIT) throw new HttpError(429, 'Too many messages this hour. Try again later.', 'SUPPORT_RATE_LIMITED')
      await tx.supportMessage.create({ data: { userId, requestId, sender: 'user', body: message } })
      return { created: true }
    })

    const savedReply = () => prisma.supportMessage.findFirst({
      where: { userId, requestId, sender: 'bot' }, select: { body: true },
    })
    try {
      const existing = turn.created ? null : await savedReply()
      if (existing) return response(existing.body)
      const rows = await prisma.supportMessage.findMany({
        where: { userId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: HISTORY_LIMIT,
        select: { sender: true, body: true, requestId: true },
      })
      const history: SupportTurn[] = rows.reverse()
        .filter(row => row.requestId !== requestId)
        .map(row => ({ sender: row.sender === 'user' ? 'user' : 'bot', body: row.body }))
      history.push({ sender: 'user', body: message })
      const answer = await supportEngine.reply(history)
      try {
        await prisma.supportMessage.create({ data: { userId, requestId, sender: 'bot', body: answer } })
      } catch (error) {
        if (!uniqueConflict(error)) throw error
        return response((await savedReply())?.body ?? null)
      }
      return reply.code(turn.created ? 201 : 200).send(response(answer))
    } catch {
      request.log.warn({ category: 'SUPPORT_REPLY_UNAVAILABLE' }, 'support reply unavailable')
      return reply.code(200).send(response(null))
    }
  })
}
