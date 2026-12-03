import { z } from 'zod'

// ---------------------------------------------------------------------------
// Four-minute learning activity & attendance contracts
// ---------------------------------------------------------------------------

export const ACTIVITY_PROTOCOL_VERSION = 1 as const
export const ACTIVITY_POLICY_VERSION = '2026-12-03.v1'
export const ACTIVITY_NOTICE_VERSION = '2026-12-03.v1'

export const ACTIVITY_INTERVAL_SECONDS = 240
export const ACTIVITY_SAMPLE_LATE_TOLERANCE_SECONDS = 30
export const ACTIVITY_RECEIPT_GRACE_SECONDS = 120
export const ACTIVITY_CLOCK_SKEW_SECONDS = 5
export const ACTIVITY_LESSON_IDLE_TIMEOUT_SECONDS = 1800
export const ACTIVITY_LESSON_MAX_DURATION_SECONDS = 14400
export const ACTIVITY_INTERACTION_RECENCY_SECONDS = 60
export const ACTIVITY_MAX_SAMPLES_PER_REQUEST = 3
export const ACTIVITY_MAX_PAYLOAD_BYTES = 4096
export const ACTIVITY_FINALIZER_VERSION = 1

export const ACTIVITY_NOTICE_COPY =
  'During this SkillFlex session, we check for learning activity about every four minutes. Your mentor may review the session summary. If your connection drops or you leave the screen, some checks may be unconfirmed.'

export const ACTIVITY_SIGNALS = ['activity', 'connected_only'] as const
export type ActivitySignal = (typeof ACTIVITY_SIGNALS)[number]

export const ACTIVITY_EVIDENCE_CATEGORIES = ['player_progress', 'learning_interaction'] as const
export type ActivityEvidenceCategory = (typeof ACTIVITY_EVIDENCE_CATEGORIES)[number]

export const ACTIVITY_SESSION_STATES = ['open', 'finalizing', 'finalized', 'cancelled'] as const
export type ActivitySessionState = (typeof ACTIVITY_SESSION_STATES)[number]

export const ACTIVITY_CHECKPOINT_RESULTS = ['accepted', 'duplicate', 'expired', 'ineligible'] as const
export type ActivityCheckpointResult = (typeof ACTIVITY_CHECKPOINT_RESULTS)[number]

export const ACTIVITY_COVERAGE_REASONS = [
  'ok',
  'insufficient_observation',
  'cancelled',
  'outage',
  'timeout',
  'finished',
] as const
export type ActivityCoverageReason = (typeof ACTIVITY_COVERAGE_REASONS)[number]

export const ATTENDANCE_DECISION_STATES = ['pending_review', 'present', 'absent', 'excused'] as const
export type AttendanceDecisionState = (typeof ATTENDANCE_DECISION_STATES)[number]

export const ATTENDANCE_DECISION_LABELS: Record<AttendanceDecisionState, string> = {
  pending_review: 'Pending review',
  present: 'Present',
  absent: 'Absent',
  excused: 'Excused',
}

export const ATTENDANCE_EVIDENCE_SOURCES = [
  'in_app_activity',
  'meeting_link_opened',
  'mentor_review',
  'provider_report',
] as const
export type AttendanceEvidenceSource = (typeof ATTENDANCE_EVIDENCE_SOURCES)[number]

export const ATTENDANCE_EVIDENCE_LABELS: Record<AttendanceEvidenceSource, string> = {
  in_app_activity: 'In-app activity',
  meeting_link_opened: 'Meeting link opened',
  mentor_review: 'Mentor review',
  provider_report: 'Provider report',
}

export const ATTENDANCE_REASON_CODES = [
  'observed_participation',
  'verified_externally',
  'technical_disruption',
  'excused_absence',
  'no_evidence',
  'correction',
  'other',
] as const
export type AttendanceReasonCode = (typeof ATTENDANCE_REASON_CODES)[number]

export const ATTENDANCE_REASON_LABELS: Record<AttendanceReasonCode, string> = {
  observed_participation: 'Observed participation',
  verified_externally: 'Verified externally',
  technical_disruption: 'Technical disruption',
  excused_absence: 'Excused absence',
  no_evidence: 'No verification evidence',
  correction: 'Correction',
  other: 'Other',
}

const cuid = z.string().min(1).max(64)

export const openActivitySessionSchema = z
  .object({
    classId: cuid.optional(),
    lessonId: cuid.optional(),
  })
  .strict()
  .refine((v) => Boolean(v.classId) !== Boolean(v.lessonId), {
    message: 'Provide exactly one of classId or lessonId',
  })
export type OpenActivitySessionInput = z.infer<typeof openActivitySessionSchema>

export const checkpointSampleSchema = z
  .object({
    slot: z.number().int().min(0).max(10_000),
    sampledAt: z.string().datetime({ offset: true }),
    signal: z.enum(ACTIVITY_SIGNALS),
    evidence: z.enum(ACTIVITY_EVIDENCE_CATEGORIES).optional(),
  })
  .strict()
  .superRefine((sample, ctx) => {
    if (sample.signal === 'activity' && !sample.evidence) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['evidence'],
        message: 'evidence is required when signal is activity',
      })
    }
    if (sample.signal === 'connected_only' && sample.evidence !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['evidence'],
        message: 'evidence is only allowed when signal is activity',
      })
    }
  })
export type CheckpointSampleInput = z.infer<typeof checkpointSampleSchema>

export const submitCheckpointsSchema = z
  .object({
    version: z.literal(ACTIVITY_PROTOCOL_VERSION),
    samples: z.array(checkpointSampleSchema).min(1).max(ACTIVITY_MAX_SAMPLES_PER_REQUEST),
  })
  .strict()
  .superRefine((body, ctx) => {
    const seen = new Set<number>()
    for (let i = 0; i < body.samples.length; i += 1) {
      const slot = body.samples[i]!.slot
      if (seen.has(slot)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['samples', i, 'slot'],
          message: 'Duplicate slot in request',
        })
      }
      seen.add(slot)
    }
  })
export type SubmitCheckpointsInput = z.infer<typeof submitCheckpointsSchema>

export const mentorAttendanceQuerySchema = z.object({
  state: z.enum(ATTENDANCE_DECISION_STATES).optional(),
  q: z.string().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
})
export type MentorAttendanceQuery = z.infer<typeof mentorAttendanceQuerySchema>

export const updateAttendanceDecisionSchema = z
  .object({
    state: z.enum(ATTENDANCE_DECISION_STATES),
    reasonCode: z.enum(ATTENDANCE_REASON_CODES),
    expectedRevision: z.number().int().min(1),
    idempotencyKey: z.string().min(1).max(120),
    note: z.string().max(500).optional(),
  })
  .strict()
export type UpdateAttendanceDecisionInput = z.infer<typeof updateAttendanceDecisionSchema>

export const orgAttendanceReportQuerySchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  cohortId: cuid.optional(),
})
export type OrgAttendanceReportQuery = z.infer<typeof orgAttendanceReportQuerySchema>
