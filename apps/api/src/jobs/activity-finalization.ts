import { prisma } from '@skillflex/db'
import type { FastifyBaseLogger } from 'fastify'
import { env } from '../lib/env.js'
import {
  finalizeActivitySessionById,
  type ActivityServiceDeps,
} from '../modules/activity/service.js'

const DEFAULT_BATCH_SIZE = 100
const DEFAULT_CLEANUP_BATCH_SIZE = 500
const FINALIZER_INTERVAL_MS = 60 * 1000

/**
 * Find eligible open/finalizing sessions whose finalizeAfter has passed (or
 * whose liveClass has ended/cancelled past the receipt grace window) and
 * finalize them in bounded batches.
 */
export async function runActivityFinalizationBatch(
  log?: FastifyBaseLogger,
  deps?: ActivityServiceDeps & { batchSize?: number; checkpointRetentionDays?: number },
): Promise<{ finalized: number; purgedCheckpoints: number }> {
  const clock = deps?.clock ?? (() => new Date())
  const now = clock()
  const batchSize = deps?.batchSize ?? DEFAULT_BATCH_SIZE
  const graceMs =
    (deps?.timing?.receiptGraceSeconds ?? env.ACTIVITY_RECEIPT_GRACE_SECONDS) * 1000
  const maxLessonMs =
    (deps?.timing?.lessonMaxDurationSeconds ?? env.ACTIVITY_LESSON_MAX_DURATION_SECONDS) * 1000

  // 1. Propagate ended/cancelled live classes that have not yet set finalizeAfter.
  const endedCutoff = new Date(now.getTime() - graceMs)
  const pendingClassSessions = await prisma.learningActivitySession.findMany({
    where: {
      state: 'open',
      classId: { not: null },
      finalizeAfter: null,
      liveClass: {
        OR: [{ status: 'cancelled' }, { endedAt: { not: null, lte: endedCutoff } }],
      },
    },
    take: batchSize,
    select: { id: true, liveClass: { select: { status: true, endedAt: true } } },
  })

  for (const row of pendingClassSessions) {
    const endedAt = row.liveClass?.endedAt ?? now
    await prisma.learningActivitySession.updateMany({
      where: { id: row.id, finalizeAfter: null },
      data: {
        effectiveEndAt: endedAt,
        finalizeAfter:
          row.liveClass?.status === 'cancelled'
            ? now
            : new Date(endedAt.getTime() + graceMs),
        state: row.liveClass?.status === 'cancelled' ? 'cancelled' : 'finalizing',
      },
    })
  }

  // 2. Finalize due sessions (bounded batch).
  const hardLessonCutoff = new Date(now.getTime() - maxLessonMs)
  const due = await prisma.learningActivitySession.findMany({
    where: {
      state: { in: ['open', 'finalizing'] },
      OR: [
        { finalizeAfter: { not: null, lte: now } },
        { lessonId: { not: null }, effectiveStartAt: { lte: hardLessonCutoff } },
      ],
    },
    orderBy: { finalizeAfter: 'asc' },
    take: batchSize,
    select: { id: true },
  })

  let finalized = 0
  for (const item of due) {
    try {
      const result = await finalizeActivitySessionById(item.id, deps)
      if (result) finalized += 1
    } catch (err) {
      log?.error({ err, sessionId: item.id }, 'activity finalization failed for session')
    }
  }

  // 3. Expire raw checkpoint rows ONLY for already-finalized sessions past
  // the retention window. Summaries survive raw cleanup.
  const retentionDays =
    deps?.checkpointRetentionDays ?? env.ACTIVITY_CHECKPOINT_RETENTION_DAYS
  const purgeBefore = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000)

  const purgedResult = await prisma.$executeRaw`
    DELETE FROM public.activity_checkpoints
    WHERE ("sessionId", "slotIndex") IN (
      SELECT c."sessionId", c."slotIndex"
      FROM public.activity_checkpoints c
      INNER JOIN public.learning_activity_sessions s ON s.id = c."sessionId"
      INNER JOIN public.attendance_summaries sum ON sum."sessionId" = s.id
      WHERE s.state IN ('finalized', 'cancelled')
        AND s."finalizedAt" IS NOT NULL
        AND s."finalizedAt" <= ${purgeBefore}
      LIMIT ${DEFAULT_CLEANUP_BATCH_SIZE}
    )
  `
  const purgedCheckpoints = typeof purgedResult === 'number' ? purgedResult : Number(purgedResult)

  if (finalized > 0 || purgedCheckpoints > 0) {
    log?.info({ finalized, purgedCheckpoints }, 'activity finalization batch complete')
  }

  return { finalized, purgedCheckpoints }
}

export function startActivityFinalizationJob(log: FastifyBaseLogger): NodeJS.Timeout {
  setTimeout(() => {
    void runActivityFinalizationBatch(log).catch((err) =>
      log.error({ err }, 'activity finalization startup run crashed'),
    )
  }, 15_000)

  const timer = setInterval(() => {
    void runActivityFinalizationBatch(log).catch((err) =>
      log.error({ err }, 'activity finalization job crashed'),
    )
  }, FINALIZER_INTERVAL_MS)

  timer.unref()
  return timer
}
