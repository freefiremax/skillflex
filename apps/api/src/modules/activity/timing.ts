import { createHmac } from 'node:crypto'
import {
  ACTIVITY_CLOCK_SKEW_SECONDS,
  ACTIVITY_INTERVAL_SECONDS,
  ACTIVITY_LESSON_IDLE_TIMEOUT_SECONDS,
  ACTIVITY_LESSON_MAX_DURATION_SECONDS,
  ACTIVITY_RECEIPT_GRACE_SECONDS,
  ACTIVITY_SAMPLE_LATE_TOLERANCE_SECONDS,
  type ActivityCheckpointResult,
} from '@skillflex/shared'

export interface ActivityTimingConfig {
  intervalSeconds: number
  sampleLateToleranceSeconds: number
  receiptGraceSeconds: number
  clockSkewSeconds: number
  lessonIdleTimeoutSeconds: number
  lessonMaxDurationSeconds: number
}

export const DEFAULT_ACTIVITY_TIMING: ActivityTimingConfig = {
  intervalSeconds: ACTIVITY_INTERVAL_SECONDS,
  sampleLateToleranceSeconds: ACTIVITY_SAMPLE_LATE_TOLERANCE_SECONDS,
  receiptGraceSeconds: ACTIVITY_RECEIPT_GRACE_SECONDS,
  clockSkewSeconds: ACTIVITY_CLOCK_SKEW_SECONDS,
  lessonIdleTimeoutSeconds: ACTIVITY_LESSON_IDLE_TIMEOUT_SECONDS,
  lessonMaxDurationSeconds: ACTIVITY_LESSON_MAX_DURATION_SECONDS,
}

/**
 * Deterministic per-student phase in [0, intervalSeconds) derived from a keyed
 * HMAC of the session identity. Stable across retries, tabs, and app restarts.
 */
export function derivePhaseSeconds(
  sessionKey: string,
  intervalSeconds: number,
  secret: string,
): number {
  const digest = createHmac('sha256', secret).update(sessionKey).digest()
  const uint = digest.readUInt32BE(0)
  return uint % intervalSeconds
}

export function windowStartMs(anchorAt: Date, slot: number, intervalSeconds: number): number {
  return anchorAt.getTime() + slot * intervalSeconds * 1000
}

export function windowEndMs(anchorAt: Date, slot: number, intervalSeconds: number): number {
  return anchorAt.getTime() + (slot + 1) * intervalSeconds * 1000
}

/**
 * First full window [windowStart, windowEnd) whose start is >= effectiveStartAt.
 * Partial leading windows are not expected.
 */
export function computeFirstEligibleSlot(
  anchorAt: Date,
  effectiveStartAt: Date,
  intervalSeconds: number,
): number {
  const deltaMs = effectiveStartAt.getTime() - anchorAt.getTime()
  if (deltaMs <= 0) return 0
  return Math.ceil(deltaMs / (intervalSeconds * 1000))
}

/**
 * Exclusive upper bound of full windows whose end is <= effectiveEndAt.
 * Partial trailing windows are excluded.
 */
export function computeLastEligibleSlotExclusive(
  anchorAt: Date,
  effectiveEndAt: Date,
  intervalSeconds: number,
): number {
  const deltaMs = effectiveEndAt.getTime() - anchorAt.getTime()
  if (deltaMs <= 0) return 0
  return Math.floor(deltaMs / (intervalSeconds * 1000))
}

export function computeExpectedSlots(
  anchorAt: Date,
  effectiveStartAt: Date,
  effectiveEndAt: Date,
  intervalSeconds: number,
): { firstSlot: number; lastSlotExclusive: number; expectedCount: number } {
  const firstSlot = computeFirstEligibleSlot(anchorAt, effectiveStartAt, intervalSeconds)
  const lastSlotExclusive = computeLastEligibleSlotExclusive(
    anchorAt,
    effectiveEndAt,
    intervalSeconds,
  )
  return {
    firstSlot,
    lastSlotExclusive,
    expectedCount: Math.max(0, lastSlotExclusive - firstSlot),
  }
}

export interface EvaluateSampleParams {
  slot: number
  sampledAt: Date
  now: Date
  anchorAt: Date
  effectiveStartAt: Date
  effectiveEndAt: Date | null
  phaseSeconds: number
  sessionState: string
  timing: ActivityTimingConfig
}

/**
 * Validate a single checkpoint sample against half-open window bounds,
 * per-student phase, late sampling tolerance, receipt grace, and clock skew.
 */
export function evaluateSampleEligibility(
  params: EvaluateSampleParams,
): Exclude<ActivityCheckpointResult, 'duplicate'> {
  const {
    slot,
    sampledAt,
    now,
    anchorAt,
    effectiveStartAt,
    effectiveEndAt,
    phaseSeconds,
    sessionState,
    timing,
  } = params

  if (sessionState === 'finalized' || sessionState === 'cancelled') {
    return 'ineligible'
  }

  const firstSlot = computeFirstEligibleSlot(anchorAt, effectiveStartAt, timing.intervalSeconds)
  if (slot < firstSlot) {
    return 'ineligible'
  }

  if (effectiveEndAt) {
    const lastSlotExclusive = computeLastEligibleSlotExclusive(
      anchorAt,
      effectiveEndAt,
      timing.intervalSeconds,
    )
    if (slot >= lastSlotExclusive) {
      return 'ineligible'
    }
  }

  const wStart = windowStartMs(anchorAt, slot, timing.intervalSeconds)
  const wEnd = windowEndMs(anchorAt, slot, timing.intervalSeconds)
  const scheduledMs = wStart + phaseSeconds * 1000
  const skewMs = timing.clockSkewSeconds * 1000
  const lateTolMs = timing.sampleLateToleranceSeconds * 1000
  const graceMs = timing.receiptGraceSeconds * 1000

  const nowMs = now.getTime()
  const sampledMs = sampledAt.getTime()

  // Reject delayed deliveries past windowEnd + receiptGrace.
  if (nowMs > wEnd + graceMs) {
    return 'expired'
  }

  // Reject early arrivals before the scheduled sample time (with small clock skew).
  if (nowMs < scheduledMs - skewMs) {
    return 'ineligible'
  }

  // Reject future client timestamps (beyond clock skew).
  if (sampledMs > nowMs + skewMs) {
    return 'ineligible'
  }

  // Sample must have been captured near the assigned phase and inside the slot.
  const earliestSampleMs = scheduledMs - skewMs
  const latestSampleMs = Math.min(wEnd, scheduledMs + lateTolMs) + skewMs
  if (sampledMs < earliestSampleMs || sampledMs > latestSampleMs) {
    return 'ineligible'
  }

  return 'accepted'
}
