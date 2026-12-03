import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ACTIVITY_INTERACTION_RECENCY_SECONDS,
  ACTIVITY_MAX_SAMPLES_PER_REQUEST,
  ACTIVITY_PROTOCOL_VERSION,
  type ActivityCheckpointResult,
  type ActivityEvidenceCategory,
  type ActivitySignal,
} from '@skillflex/shared'
import { ApiRequestError, api } from './api'

export interface ActivitySchedule {
  sessionId: string
  contextType: 'live_class' | 'lesson'
  state: string
  serverNow: string
  anchorAt: string
  effectiveStartAt: string
  effectiveEndAt: string | null
  finalizedAt: string | null
  intervalSeconds: number
  phaseSeconds: number
  lateToleranceSeconds: number
  receiptGraceSeconds: number
  firstEligibleSlot: number
  summary?: {
    expectedCount: number
    deliveredCount: number
    observedCount: number
    unconfirmedCount: number
    coverageReason: string | null
    finalizedAt: string
  } | null
  provisional?: {
    expectedCount: number
    deliveredCount: number
    observedCount: number
    unconfirmedCount: number
  }
}

interface OutboxSample {
  slot: number
  sampledAt: string
  signal: ActivitySignal
  evidence?: ActivityEvidenceCategory
}

export type TrackerUiState =
  | 'idle'
  | 'disabled'
  | 'ready'
  | 'recording'
  | 'retrying'
  | 'finalizing'
  | 'completed'

function outboxKey(studentId: string, sessionId: string) {
  return `skillflex.activity.outbox.${studentId}.${sessionId}`
}

function readOutbox(studentId: string, sessionId: string): OutboxSample[] {
  try {
    const raw = localStorage.getItem(outboxKey(studentId, sessionId))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.slice(-ACTIVITY_MAX_SAMPLES_PER_REQUEST) : []
  } catch {
    return []
  }
}

function writeOutbox(studentId: string, sessionId: string, samples: OutboxSample[]) {
  try {
    if (samples.length === 0) {
      localStorage.removeItem(outboxKey(studentId, sessionId))
    } else {
      localStorage.setItem(
        outboxKey(studentId, sessionId),
        JSON.stringify(samples.slice(-ACTIVITY_MAX_SAMPLES_PER_REQUEST)),
      )
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function useActivityTracker(options: {
  contextType: 'lesson' | 'live_class'
  contextId: string | undefined
  studentId: string | undefined
  enabled: boolean
  hasPlayerProgress: () => boolean
  lastInteractionAt: number
}) {
  const { contextType, contextId, studentId, enabled, hasPlayerProgress, lastInteractionAt } =
    options

  const [uiState, setUiState] = useState<TrackerUiState>('idle')
  const [schedule, setSchedule] = useState<ActivitySchedule | null>(null)
  const [nextCheckAt, setNextCheckAt] = useState<Date | null>(null)
  const [lastResult, setLastResult] = useState<ActivityCheckpointResult | null>(null)

  const scheduleRef = useRef<ActivitySchedule | null>(null)
  const clockOffsetMsRef = useRef(0)
  const lastInteractionRef = useRef(lastInteractionAt)
  const hasProgressRef = useRef(hasPlayerProgress)
  const timerRef = useRef<number | null>(null)
  const retryTimerRef = useRef<number | null>(null)
  const mountedRef = useRef(true)

  lastInteractionRef.current = lastInteractionAt
  hasProgressRef.current = hasPlayerProgress

  const serverNowMs = useCallback(() => Date.now() + clockOffsetMsRef.current, [])

  const flushOutbox = useCallback(
    async (session: ActivitySchedule, attempt = 0) => {
      if (!studentId || !mountedRef.current) return
      const nowMs = serverNowMs()
      const anchorMs = new Date(session.anchorAt).getTime()
      const graceMs = session.receiptGraceSeconds * 1000
      const intervalMs = session.intervalSeconds * 1000

      // Drop samples past receipt grace
      const valid = readOutbox(studentId, session.sessionId).filter((s) => {
        const wEnd = anchorMs + (s.slot + 1) * intervalMs
        return nowMs <= wEnd + graceMs
      })
      writeOutbox(studentId, session.sessionId, valid)

      if (valid.length === 0) return

      try {
        const res = await api.post<{
          sessionId: string
          serverNow: string
          results: Array<{ slot: number; result: ActivityCheckpointResult }>
        }>(`/activity/sessions/${session.sessionId}/checkpoints`, {
          version: ACTIVITY_PROTOCOL_VERSION,
          samples: valid,
        })

        if (!mountedRef.current) return
        clockOffsetMsRef.current = new Date(res.serverNow).getTime() - Date.now()

        // Remove all processed slots from outbox
        const processed = new Set(res.results.map((r) => r.slot))
        const remaining = readOutbox(studentId, session.sessionId).filter(
          (s) => !processed.has(s.slot),
        )
        writeOutbox(studentId, session.sessionId, remaining)

        const latest = res.results[res.results.length - 1]?.result ?? null
        setLastResult(latest)
        setUiState(session.state === 'finalizing' ? 'finalizing' : 'recording')
      } catch (err) {
        if (!mountedRef.current) return
        const retryable =
          err instanceof ApiRequestError &&
          (err.status === 0 || err.status === 429 || err.status >= 500)

        if (retryable && attempt < 4) {
          setUiState('retrying')
          const backoffMs = Math.min(30_000, 1500 * 2 ** attempt + Math.random() * 1000)
          retryTimerRef.current = window.setTimeout(() => {
            void flushOutbox(session, attempt + 1)
          }, backoffMs)
        } else if (err instanceof ApiRequestError && err.status >= 400 && err.status < 500) {
          writeOutbox(studentId, session.sessionId, [])
        }
      }
    },
    [studentId, serverNowMs],
  )

  const scheduleNextSample = useCallback(
    (session: ActivitySchedule) => {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
      if (session.state === 'finalized' || session.state === 'cancelled') {
        setNextCheckAt(null)
        setUiState('completed')
        return
      }

      const nowMs = serverNowMs()
      const anchorMs = new Date(session.anchorAt).getTime()
      const intervalMs = session.intervalSeconds * 1000
      const phaseMs = session.phaseSeconds * 1000
      const lateTolMs = session.lateToleranceSeconds * 1000

      let slot = Math.max(
        session.firstEligibleSlot,
        Math.floor((nowMs - anchorMs) / intervalMs),
      )
      let dueMs = anchorMs + slot * intervalMs + phaseMs
      if (nowMs > dueMs + lateTolMs) {
        slot += 1
        dueMs = anchorMs + slot * intervalMs + phaseMs
      }

      setNextCheckAt(new Date(dueMs))
      const delayMs = Math.max(0, dueMs - nowMs)

      timerRef.current = window.setTimeout(() => {
        if (!mountedRef.current || !studentId) return

        if (document.visibilityState === 'visible') {
          const captureMs = serverNowMs()
          const hasProg = hasProgressRef.current()
          const recentInteract =
            Date.now() - lastInteractionRef.current <=
            ACTIVITY_INTERACTION_RECENCY_SECONDS * 1000

          let sample: OutboxSample
          if (hasProg) {
            sample = {
              slot,
              sampledAt: new Date(captureMs).toISOString(),
              signal: 'activity',
              evidence: 'player_progress',
            }
          } else if (recentInteract) {
            sample = {
              slot,
              sampledAt: new Date(captureMs).toISOString(),
              signal: 'activity',
              evidence: 'learning_interaction',
            }
          } else {
            sample = {
              slot,
              sampledAt: new Date(captureMs).toISOString(),
              signal: 'connected_only',
            }
          }

          const current = readOutbox(studentId, session.sessionId).filter((s) => s.slot !== slot)
          current.push(sample)
          writeOutbox(studentId, session.sessionId, current)
          void flushOutbox(session)
        }

        scheduleNextSample(session)
      }, delayMs)
    },
    [studentId, serverNowMs, flushOutbox],
  )

  const refreshStatus = useCallback(async () => {
    const current = scheduleRef.current
    if (!current) return
    const updated = await api.get<ActivitySchedule>(`/activity/sessions/${current.sessionId}`)
    if (!mountedRef.current) return
    clockOffsetMsRef.current = new Date(updated.serverNow).getTime() - Date.now()
    scheduleRef.current = updated
    setSchedule(updated)
    if (updated.state === 'finalized' || updated.state === 'cancelled') {
      setUiState('completed')
      setNextCheckAt(null)
    } else if (updated.state === 'finalizing') {
      setUiState('finalizing')
    }
  }, [])

  const finishSession = useCallback(async () => {
    const current = scheduleRef.current
    if (!current || current.contextType !== 'lesson') return
    const updated = await api.post<ActivitySchedule>(
      `/activity/sessions/${current.sessionId}/finish`,
    )
    if (!mountedRef.current) return
    scheduleRef.current = updated
    setSchedule(updated)
    setUiState(updated.state === 'finalized' ? 'completed' : 'finalizing')
    setNextCheckAt(null)
  }, [])

  useEffect(() => {
    mountedRef.current = true
    if (!enabled || !contextId || !studentId) {
      setUiState('idle')
      return
    }

    let cancelled = false

    async function init() {
      try {
        const payload = contextType === 'lesson' ? { lessonId: contextId } : { classId: contextId }
        const res = await api.post<ActivitySchedule>('/activity/sessions', payload)
        if (cancelled || !mountedRef.current) return
        clockOffsetMsRef.current = new Date(res.serverNow).getTime() - Date.now()
        scheduleRef.current = res
        setSchedule(res)
        setUiState(
          res.state === 'finalized'
            ? 'completed'
            : res.state === 'finalizing'
              ? 'finalizing'
              : 'ready',
        )
        void flushOutbox(res)
        scheduleNextSample(res)
      } catch (err) {
        if (cancelled || !mountedRef.current) return
        if (err instanceof ApiRequestError && err.status === 403) {
          setUiState('disabled')
        }
      }
    }

    void init()

    const handleVisibilityOrOnline = () => {
      const current = scheduleRef.current
      if (!current) return
      if (document.visibilityState === 'visible') {
        void flushOutbox(current)
        scheduleNextSample(current)
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityOrOnline)
    window.addEventListener('online', handleVisibilityOrOnline)

    return () => {
      cancelled = true
      mountedRef.current = false
      if (timerRef.current) window.clearTimeout(timerRef.current)
      if (retryTimerRef.current) window.clearTimeout(retryTimerRef.current)
      document.removeEventListener('visibilitychange', handleVisibilityOrOnline)
      window.removeEventListener('online', handleVisibilityOrOnline)
    }
  }, [contextType, contextId, studentId, enabled, flushOutbox, scheduleNextSample])

  return {
    uiState,
    schedule,
    nextCheckAt,
    lastResult,
    refreshStatus,
    finishSession,
  }
}
