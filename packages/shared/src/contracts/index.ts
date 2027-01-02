import { z } from 'zod'
import {
  SUPPORTED_LANGUAGES,
  SKILLS,
  SWITCH_REASON_CODES,
  CONSENT_SCOPES,
} from '../enums.js'
import { PRACTICE_WORD_IDS } from '../pronunciation.js'

/** Shared primitives */
export const cuid = z.string().min(1)
export const emailSchema = z.string().trim().max(254).email().toLowerCase()
const validPassword = (value: string) => !value.includes('\0') && new TextEncoder().encode(value).length <= 72
export const passwordSchema = z.string().min(8, 'At least 8 characters')
  .refine(validPassword, 'At most 72 bytes, without null characters')

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

const collegeCode = z.string().trim().min(2).max(120).regex(/^[a-z0-9-]+$/)

export const registerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: emailSchema,
  password: passwordSchema,
  role: z.enum(['student', 'mentor']).default('student'),
  /** Colleges are joined by slug at signup; mentors pass nothing. */
  orgSlug: collegeCode.optional(),
  preferredLanguages: z.array(z.enum(SUPPORTED_LANGUAGES)).min(1).default(['en', 'hi']),
  /** DPDP: video consent must be explicit and captured at signup. */
  consentVideoRecording: z.boolean().default(false),
  guardianName: z.string().trim().min(2).max(120).optional(),
  guardianEmail: emailSchema.optional(),
}).strict().refine((body) => body.role === 'student' ? !!body.orgSlug : !body.orgSlug, {
  path: ['orgSlug'], message: 'A college code is required only for students',
})
export type RegisterInput = z.infer<typeof registerSchema>

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(72).refine(validPassword),
}).strict()
export type LoginInput = z.infer<typeof loginSchema>

// ---------------------------------------------------------------------------
// Curriculum
// ---------------------------------------------------------------------------

export const rubricCriterionSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  max: z.number().int().min(1).max(10).default(5),
})
export type RubricCriterion = z.infer<typeof rubricCriterionSchema>

export const createTrackSchema = z.object({
  slug: z.string().min(2).regex(/^[a-z0-9-]+$/, 'lowercase-with-dashes'),
  title: z.string().min(2),
  description: z.string().optional(),
  order: z.number().int().default(0),
})

export const createAssignmentSchema = z.object({
  lessonId: cuid,
  title: z.string().min(2),
  brief: z.string().min(10),
  rubric: z.array(rubricCriterionSchema).min(1),
  maxDurationSeconds: z.number().int().min(15).max(600).default(120),
})

// ---------------------------------------------------------------------------
// Submissions
// ---------------------------------------------------------------------------

export const createSubmissionSchema = z.object({
  attempt: z.union([z.literal(1), z.literal(2)]).default(1),
  assignmentId: cuid,
  mediaId: cuid,
  note: z.string().max(1000).optional(),
})
export type CreateSubmissionInput = z.infer<typeof createSubmissionSchema>

// ---------------------------------------------------------------------------
// Feedback — human authored. rubricScores is the structured half that rolls
// up into the accreditation dashboard; freeform is the mentorship half.
// ---------------------------------------------------------------------------

export const createFeedbackSchema = z.object({
  submissionId: cuid,
  rubricScores: z.record(z.string(), z.number().int().min(0).max(10)),
  freeform: z.string().trim().min(20, 'Give the student something real to work with'),
  strengths: z.string().max(2000).optional(),
  nextStep: z.string().max(2000).optional(),
})
export type CreateFeedbackInput = z.infer<typeof createFeedbackSchema>

// ---------------------------------------------------------------------------
// Mentorship
// ---------------------------------------------------------------------------

export const mentorSearchSchema = z.object({
  language: z.enum(SUPPORTED_LANGUAGES).optional(),
  skill: z.enum(SKILLS).optional(),
  q: z.string().max(120).optional(),
})

export const switchMentorSchema = z.object({
  toMentorId: cuid,
  reasonCode: z.enum(SWITCH_REASON_CODES).refine((reason) => reason !== 'initial_assignment'),
  note: z.string().max(1000).optional(),
})
export type SwitchMentorInput = z.infer<typeof switchMentorSchema>

export const updateMentorProfileSchema = z.object({
  headline: z.string().max(200).optional(),
  bio: z.string().max(4000).optional(),
  languages: z.array(z.enum(SUPPORTED_LANGUAGES)).min(1).optional(),
  skills: z.array(z.enum(SKILLS)).optional(),
  maxActiveStudents: z.number().int().min(1).max(200).optional(),
  isAcceptingStudents: z.boolean().optional(),
}).strict()

// ---------------------------------------------------------------------------
// Org / admin
// ---------------------------------------------------------------------------

export const createOrgSchema = z.object({
  name: z.string().min(2),
  slug: collegeCode,
  state: z.string().optional(),
  city: z.string().optional(),
  seats: z.number().int().min(1).default(100),
})

export const createCohortSchema = z.object({
  name: z.string().min(2),
  year: z.number().int().min(2000).max(2100),
})

// ---------------------------------------------------------------------------
// Live lectures + recordings
// ---------------------------------------------------------------------------

/**
 * Plain object, no refinements — `.partial()` below needs it to still be a
 * ZodObject, and a `.refine()` would turn it into a ZodEffects that has no
 * `.partial()`.
 */
const liveClassFields = z.object({
  title: z.string().min(4).max(160),
  description: z.string().max(4000).optional(),
  /** Ties a lecture to the same skill vocabulary mentors are matched on. */
  skill: z.enum(SKILLS).optional(),
  language: z.enum(SUPPORTED_LANGUAGES).default('en'),
  scheduledAt: z.coerce.date(),
  durationMinutes: z.number().int().min(10).max(240).default(45),
  capacity: z.number().int().min(1).max(1000).default(100),
  /** Whatever room the mentor is using — Meet, Zoom, Jitsi. */
  joinUrl: z.string().url().max(500).optional(),
})

export const createLiveClassSchema = liveClassFields.extend({
  /**
   * A minute of slack rather than a hard `> now`: the mentor's clock, the
   * browser's clock and the server's clock are never quite the same, and
   * rejecting "in 30 seconds" as being in the past is indefensible.
   */
  scheduledAt: z.coerce
    .date()
    .refine((d) => d.getTime() > Date.now() - 60_000, 'Pick a time in the future'),
})
export type CreateLiveClassInput = z.infer<typeof createLiveClassSchema>

/** Reschedule/retitle. Every field optional; the past-time guard is dropped so
 *  a mentor can still correct the details of a class already under way. */
export const updateLiveClassSchema = liveClassFields.partial()
export type UpdateLiveClassInput = z.infer<typeof updateLiveClassSchema>

export const liveClassSearchSchema = z.object({
  language: z.enum(SUPPORTED_LANGUAGES).optional(),
  skill: z.enum(SKILLS).optional(),
  q: z.string().max(120).optional(),
})

export const publishRecordingSchema = z.object({
  mediaId: cuid,
  durationSeconds: z.number().int().min(1).max(6 * 60 * 60).optional(),
})
export type PublishRecordingInput = z.infer<typeof publishRecordingSchema>

export const createRecordedLectureSchema = z.object({
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(120),
  description: z.string().trim().max(1000).optional(),
  skill: z.enum(SKILLS).optional(),
  language: z.enum(SUPPORTED_LANGUAGES),
  mediaId: cuid,
  durationMinutes: z.number().int().min(1).max(480).optional(),
})
export type CreateRecordedLectureInput = z.infer<typeof createRecordedLectureSchema>

export const recordingProgressSchema = z.object({
  watchedSeconds: z.number().int().min(0).max(6 * 60 * 60),
})

// ---------------------------------------------------------------------------
// Consent (DPDP)
// ---------------------------------------------------------------------------

export const grantConsentSchema = z.object({
  scope: z.enum(CONSENT_SCOPES),
  granted: z.boolean(),
  guardianName: z.string().min(2).optional(),
  guardianEmail: emailSchema.optional(),
})

// ---------------------------------------------------------------------------
// Pronunciation practice
// ---------------------------------------------------------------------------

/**
 * One logged practice attempt. Note what is NOT here: any score, level or
 * grade. `matched` is a binary "did the recogniser hear the word or not" — the
 * table it lands in has no column for anything more, deliberately. See the
 * header of ../pronunciation.ts and docs/data-model.md.
 */
export const recordAttemptSchema = z.object({
  /** Null/absent for a word the student typed in themselves. */
  wordId: z
    .string()
    .refine((id) => PRACTICE_WORD_IDS.includes(id), 'Unknown practice word')
    .optional(),
  word: z.string().min(1).max(60),
  /** What the recogniser returned. Absent when it heard nothing at all. */
  heard: z.string().max(200).optional(),
  matched: z.boolean(),
  /** 'browser' today; the seam for a cloud engine later. */
  engine: z.enum(['browser']).default('browser'),
})
export type RecordAttemptInput = z.infer<typeof recordAttemptSchema>

// ---------------------------------------------------------------------------
// Gamified battle: spelling / sentence / quiz.
//
// `score` and `total` are objective counts against a fixed answer key, never a
// percentage or a grade. A "win" is score === total — the student got every
// item right, same spirit as the drill's `matched`. The API stores the fact;
// it does not grade it.
// ---------------------------------------------------------------------------

export const recordBattleAttemptSchema = z.object({
  mode: z.enum(['spelling', 'sentence', 'quiz']),
  score: z.number().int().min(0).max(20),
  total: z.number().int().min(1).max(20),
  durationSeconds: z.number().int().min(0).max(6 * 60 * 60).default(0),
})
export type RecordBattleAttemptInput = z.infer<typeof recordBattleAttemptSchema>

// ---------------------------------------------------------------------------
// AI Support chat.
//
// The one place in the product where a machine writes prose to a student — and
// it is scoped to the app, not to their English. It answers "my mic won't
// record", "where is my feedback", "I can't sign in". It never sees a
// submission, a rubric score or a Feedback row, so it structurally cannot
// assess anyone (see SupportMessage in schema.prisma).
//
// 1000 chars is generous for a bug report and short enough that a pasted stack
// trace does not become the whole prompt budget.
// ---------------------------------------------------------------------------

export const sendSupportMessageSchema = z.object({
  requestId: z.uuid().optional(),
  message: z.string().trim().min(1, 'Type what went wrong').max(1000),
})
export type SendSupportMessageInput = z.infer<typeof sendSupportMessageSchema>

export * from './activity.js'


