import { prisma } from '@skillflex/db'
import type { FastifyBaseLogger } from 'fastify'
import { env } from '../lib/env.js'
import {
  finalizeActivitySessionById,
  LIVE_ACTIVITY_HARD_CLOSE_MINUTES,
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

  const endedCutoff = new Date(now.getTime() - graceMs)
  const hardLessonCutoff = new Date(now.getTime() - maxLessonMs)
  // Cancellation and finalization share one transaction in the finalizer.
  // Also recover older cancelled sessions that were closed without a summary.
  const due = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT s.id
    FROM public.learning_activity_sessions s
    LEFT JOIN public.live_classes c ON c.id = s."classId"
    LEFT JOIN public.attendance_summaries a ON a."sessionId" = s.id
    WHERE (
      s.state IN ('open', 'finalizing') AND (
        s."finalizeAfter" <= ${now}
        OR (s."lessonId" IS NOT NULL AND s."effectiveStartAt" <= ${hardLessonCutoff})
        OR c.status = 'cancelled'
        OR COALESCE(c."endedAt", c."scheduledAt" +
          make_interval(mins => c."durationMinutes" + ${LIVE_ACTIVITY_HARD_CLOSE_MINUTES}::int)) <= ${endedCutoff}
      )
    ) OR (s.state = 'cancelled' AND c.status = 'cancelled' AND a.id IS NULL)
    ORDER BY COALESCE(s."finalizeAfter", s."openedAt"), s.id
    LIMIT ${batchSize}
  `

  let finalized = 0
  for (const item of due) {
    try {
      const result = await finalizeActivitySessionById(item.id, deps)
      if (result) finalized += 1
    } catch {
      log?.error({ sessionId: item.id }, 'activity finalization failed for session')
    }
  }

  // Expire raw checkpoint rows only for already-finalized sessions past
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
    void runActivityFinalizationBatch(log).catch(() =>
      log.error({}, 'activity finalization startup run crashed'),
    )
  }, 15_000)

  const timer = setInterval(() => {
    void runActivityFinalizationBatch(log).catch(() =>
      log.error({}, 'activity finalization job crashed'),
    )
  }, FINALIZER_INTERVAL_MS)

  timer.unref()
  return timer
}
