import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  computeExpectedSlots,
  computeFirstEligibleSlot,
  DEFAULT_ACTIVITY_TIMING,
  derivePhaseSeconds,
  evaluateSampleEligibility,
} from './timing.js'

describe('activity timing math', () => {
  it('derives deterministic phase in [0, intervalSeconds)', () => {
    const p1 = derivePhaseSeconds('stu_1:class:cls_1:2026-12-03T10:00:00.000Z', 240, 'secret')
    const p2 = derivePhaseSeconds('stu_1:class:cls_1:2026-12-03T10:00:00.000Z', 240, 'secret')
    const p3 = derivePhaseSeconds('stu_2:class:cls_1:2026-12-03T10:00:00.000Z', 240, 'secret')
    assert.equal(p1, p2)
    assert.ok(p1 >= 0 && p1 < 240)
    assert.ok(p3 >= 0 && p3 < 240)
  })

  it('matches the architecture doc timing example (10:00 anchor, 10:02 join, 10:23 end -> 4 windows)', () => {
    const anchorAt = new Date('2026-12-03T10:00:00.000Z')
    const effectiveStartAt = new Date('2026-12-03T10:02:00.000Z')
    const effectiveEndAt = new Date('2026-12-03T10:23:00.000Z')

    const firstSlot = computeFirstEligibleSlot(anchorAt, effectiveStartAt, 240)
    assert.equal(firstSlot, 1) // 10:04-10:08 is slot 1

    const { lastSlotExclusive, expectedCount } = computeExpectedSlots(
      anchorAt,
      effectiveStartAt,
      effectiveEndAt,
      240,
    )
    assert.equal(lastSlotExclusive, 5) // slots 1, 2, 3, 4 end at 10:20
    assert.equal(expectedCount, 4)
  })

  it('excludes partial windows for short sessions (< 4 minutes)', () => {
    const anchorAt = new Date('2026-12-03T10:00:00.000Z')
    const effectiveStartAt = new Date('2026-12-03T10:00:00.000Z')
    const effectiveEndAt = new Date('2026-12-03T10:03:59.000Z')
    const { expectedCount } = computeExpectedSlots(anchorAt, effectiveStartAt, effectiveEndAt, 240)
    assert.equal(expectedCount, 0)
  })

  it('accepts valid sample at phaseSeconds and delayed retry within 120s grace', () => {
    const anchorAt = new Date('2026-12-03T10:00:00.000Z')
    const effectiveStartAt = new Date('2026-12-03T10:02:00.000Z')
    const phaseSeconds = 90
    // Slot 1 is 10:04:00 - 10:08:00; scheduled sample is 10:05:30
    const sampledAt = new Date('2026-12-03T10:05:30.000Z')

    // On-time delivery
    assert.equal(
      evaluateSampleEligibility({
        slot: 1,
        sampledAt,
        now: new Date('2026-12-03T10:05:31.000Z'),
        anchorAt,
        effectiveStartAt,
        effectiveEndAt: null,
        phaseSeconds,
        sessionState: 'open',
        timing: DEFAULT_ACTIVITY_TIMING,
      }),
      'accepted',
    )

    // Delayed retry at 10:09:59 (within 120s grace after 10:08:00)
    assert.equal(
      evaluateSampleEligibility({
        slot: 1,
        sampledAt,
        now: new Date('2026-12-03T10:09:59.000Z'),
        anchorAt,
        effectiveStartAt,
        effectiveEndAt: null,
        phaseSeconds,
        sessionState: 'open',
        timing: DEFAULT_ACTIVITY_TIMING,
      }),
      'accepted',
    )

    // Past 120s grace (10:10:01) -> expired
    assert.equal(
      evaluateSampleEligibility({
        slot: 1,
        sampledAt,
        now: new Date('2026-12-03T10:10:01.000Z'),
        anchorAt,
        effectiveStartAt,
        effectiveEndAt: null,
        phaseSeconds,
        sessionState: 'open',
        timing: DEFAULT_ACTIVITY_TIMING,
      }),
      'expired',
    )
  })

  it('rejects partial leading slot, early arrival, future sampledAt, and finalized session', () => {
    const anchorAt = new Date('2026-12-03T10:00:00.000Z')
    const effectiveStartAt = new Date('2026-12-03T10:02:00.000Z')
    const phaseSeconds = 90

    // Partial leading slot 0
    assert.equal(
      evaluateSampleEligibility({
        slot: 0,
        sampledAt: new Date('2026-12-03T10:01:30.000Z'),
        now: new Date('2026-12-03T10:01:31.000Z'),
        anchorAt,
        effectiveStartAt,
        effectiveEndAt: null,
        phaseSeconds,
        sessionState: 'open',
        timing: DEFAULT_ACTIVITY_TIMING,
      }),
      'ineligible',
    )

    // Early arrival before scheduledMs - skew
    assert.equal(
      evaluateSampleEligibility({
        slot: 1,
        sampledAt: new Date('2026-12-03T10:05:00.000Z'),
        now: new Date('2026-12-03T10:05:00.000Z'),
        anchorAt,
        effectiveStartAt,
        effectiveEndAt: null,
        phaseSeconds,
        sessionState: 'open',
        timing: DEFAULT_ACTIVITY_TIMING,
      }),
      'ineligible',
    )

    // Future sampledAt beyond clock skew
    assert.equal(
      evaluateSampleEligibility({
        slot: 1,
        sampledAt: new Date('2026-12-03T10:05:45.000Z'),
        now: new Date('2026-12-03T10:05:30.000Z'),
        anchorAt,
        effectiveStartAt,
        effectiveEndAt: null,
        phaseSeconds,
        sessionState: 'open',
        timing: DEFAULT_ACTIVITY_TIMING,
      }),
      'ineligible',
    )

    // Finalized session
    assert.equal(
      evaluateSampleEligibility({
        slot: 1,
        sampledAt: new Date('2026-12-03T10:05:30.000Z'),
        now: new Date('2026-12-03T10:05:35.000Z'),
        anchorAt,
        effectiveStartAt,
        effectiveEndAt: null,
        phaseSeconds,
        sessionState: 'finalized',
        timing: DEFAULT_ACTIVITY_TIMING,
      }),
      'ineligible',
    )
  })
})
