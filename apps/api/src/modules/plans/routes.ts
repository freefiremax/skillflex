import type { FastifyInstance } from 'fastify'
import { prisma, readObjectList } from '@skillflex/db'
import { badRequest, conflict, currentStudentId, notFound, requireRole } from '../../lib/auth.js'
import { buildWeeklyPlan, visiblePlanSources, withPlanLock, type PlanItem } from './service.js'

/**
 * Weekly improvement plan.
 *
 * The plan is DERIVED ONLY: it restructures feedback a human mentor already
 * wrote into a checklist. It never assesses the student and never invents
 * guidance — every item traces back to a real Feedback row via
 * sourceFeedbackIds. A plan with no source feedback is a generic to-do list,
 * which is exactly the commodity feature the concept warns against.
 */
export async function planRoutes(app: FastifyInstance) {
  /** The student's latest plan, generating one on demand if feedback is new. */
  app.get('/current', { preHandler: requireRole('student') }, async (request) => {
    const studentId = currentStudentId(request)
    const plan = await buildWeeklyPlan(studentId)
    if (!plan) {
      return {
        plan: null,
        message: 'No mentor feedback yet — your plan appears once a mentor reviews your work.',
      }
    }

    return {
      plan: {
        id: plan.id,
        weekOf: plan.weekOf,
        items: readObjectList<PlanItem>(plan.items),
        sourceFeedbackIds: readObjectList<string>(plan.sourceFeedbackIds),
        model: plan.model,
        derivedFromHumanFeedback: true,
      },
    }
  })

  /** Plan history. */
  app.get('/history', { preHandler: requireRole('student') }, async (request) => {
    const studentId = currentStudentId(request)
    const plans = await prisma.weeklyPlan.findMany({
      where: { studentId },
      orderBy: [{ weekOf: 'desc' }, { version: 'desc' }],
    })

    const visibleIds = await visiblePlanSources(studentId)
    return {
      plans: plans.filter(plan => readObjectList<string>(plan.sourceFeedbackIds).every(id => visibleIds.has(id))).map((p) => ({
        id: p.id,
        weekOf: p.weekOf,
        items: readObjectList<PlanItem>(p.items),
        sourceCount: readObjectList<string>(p.sourceFeedbackIds).length,
      })),
    }
  })

  /** Tick an item done. Purely the student's own progress tracking. */
  app.patch('/:id/items/:index', { preHandler: requireRole('student') }, async (request) => {
    const studentId = currentStudentId(request)
    const { id, index } = request.params as { id: string; index: string }
    const { done } = (request.body ?? {}) as { done?: boolean }

    if (typeof done !== 'boolean') throw badRequest('Choose a checked or unchecked state.', 'BAD_ITEM_STATE')
    const i = Number(index)
    if (!/^\d+$/.test(index) || !Number.isSafeInteger(i)) {
      throw badRequest('Item index must be a non-negative integer', 'BAD_ITEM_INDEX')
    }

    return withPlanLock(studentId, async tx => {
      const plan = await tx.weeklyPlan.findFirst({ where: { id, studentId } })
      if (!plan) throw notFound('Plan not found')
      const sources = readObjectList<string>(plan.sourceFeedbackIds)
      if ((await visiblePlanSources(studentId, sources, tx)).size !== new Set(sources).size) {
        throw notFound('Plan not found')
      }
      const newer = await tx.weeklyPlan.findFirst({
        where: { studentId, weekOf: plan.weekOf, version: { gt: plan.version } },
        select: { id: true },
      })
      if (newer) throw conflict('Your plan changed. Check the updated tasks and try again.', 'PLAN_CHANGED')

      const items = readObjectList<PlanItem>(plan.items)
      const item = items[i]
      if (!item) throw notFound('Plan item not found')
      if (item.done !== done) {
        item.done = done
        await tx.weeklyPlan.update({ where: { id }, data: { items } })
      }
      return { ok: true, items }
    })
  })
}
