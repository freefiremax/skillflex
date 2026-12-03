-- Migration: Add four-minute learning activity & attendance tables
-- Additive only. Does not drop or alter existing columns or tables.
-- Run this in PostgreSQL / Supabase SQL Editor if prisma db push has not been run,
-- and run after `prisma db push` to enforce the partial unique index and CHECK constraints.

CREATE TABLE IF NOT EXISTS public.learning_activity_sessions (
  id TEXT PRIMARY KEY,
  "studentId" TEXT NOT NULL REFERENCES public.student_profiles(id) ON DELETE CASCADE,
  "classId" TEXT REFERENCES public.live_classes(id) ON DELETE CASCADE,
  "lessonId" TEXT REFERENCES public.lessons(id) ON DELETE CASCADE,
  "orgId" TEXT REFERENCES public.organizations(id) ON DELETE SET NULL,
  "policyVersion" TEXT NOT NULL,
  "phaseSeconds" INTEGER NOT NULL,
  "anchorAt" TIMESTAMP(3) NOT NULL,
  "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "effectiveStartAt" TIMESTAMP(3) NOT NULL,
  "lastAcceptedAt" TIMESTAMP(3),
  "effectiveEndAt" TIMESTAMP(3),
  "finalizeAfter" TIMESTAMP(3),
  "finalizedAt" TIMESTAMP(3),
  state TEXT NOT NULL DEFAULT 'open',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "learning_activity_sessions_context_chk" CHECK (
    ("classId" IS NOT NULL AND "lessonId" IS NULL)
    OR ("classId" IS NULL AND "lessonId" IS NOT NULL)
  ),
  CONSTRAINT "learning_activity_sessions_phase_chk" CHECK (
    "phaseSeconds" >= 0 AND "phaseSeconds" < 240
  ),
  CONSTRAINT "learning_activity_sessions_state_chk" CHECK (
    state IN ('open', 'finalizing', 'finalized', 'cancelled')
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS "learning_activity_sessions_studentId_classId_key"
  ON public.learning_activity_sessions("studentId", "classId");

-- Partial unique index: at most one open/finalizing lesson attempt per student and lesson.
-- New attempts are allowed once prior attempts reach 'finalized' or 'cancelled'.
CREATE UNIQUE INDEX IF NOT EXISTS "learning_activity_sessions_open_lesson_key"
  ON public.learning_activity_sessions("studentId", "lessonId")
  WHERE "lessonId" IS NOT NULL AND state IN ('open', 'finalizing');

CREATE INDEX IF NOT EXISTS "learning_activity_sessions_classId_state_idx"
  ON public.learning_activity_sessions("classId", state);
CREATE INDEX IF NOT EXISTS "learning_activity_sessions_studentId_effectiveStartAt_idx"
  ON public.learning_activity_sessions("studentId", "effectiveStartAt");
CREATE INDEX IF NOT EXISTS "learning_activity_sessions_state_finalizeAfter_idx"
  ON public.learning_activity_sessions(state, "finalizeAfter");
CREATE INDEX IF NOT EXISTS "learning_activity_sessions_orgId_idx"
  ON public.learning_activity_sessions("orgId");

CREATE TABLE IF NOT EXISTS public.activity_checkpoints (
  "sessionId" TEXT NOT NULL REFERENCES public.learning_activity_sessions(id) ON DELETE CASCADE,
  "slotIndex" INTEGER NOT NULL,
  signal TEXT NOT NULL,
  evidence TEXT,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("sessionId", "slotIndex"),
  CONSTRAINT "activity_checkpoints_slot_chk" CHECK ("slotIndex" >= 0),
  CONSTRAINT "activity_checkpoints_signal_chk" CHECK (signal IN ('activity', 'connected_only')),
  CONSTRAINT "activity_checkpoints_evidence_chk" CHECK (
    (signal = 'activity' AND evidence IN ('player_progress', 'learning_interaction'))
    OR (signal = 'connected_only' AND evidence IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS "activity_checkpoints_receivedAt_idx"
  ON public.activity_checkpoints("receivedAt");

CREATE TABLE IF NOT EXISTS public.attendance_summaries (
  id TEXT PRIMARY KEY,
  "sessionId" TEXT NOT NULL UNIQUE REFERENCES public.learning_activity_sessions(id) ON DELETE CASCADE,
  "expectedCount" INTEGER NOT NULL,
  "deliveredCount" INTEGER NOT NULL,
  "observedCount" INTEGER NOT NULL,
  "unconfirmedCount" INTEGER NOT NULL,
  "intervalSeconds" INTEGER NOT NULL DEFAULT 240,
  "policyVersion" TEXT NOT NULL,
  "coverageReason" TEXT,
  "finalizerVersion" INTEGER NOT NULL DEFAULT 1,
  "finalizedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "attendance_summaries_counts_chk" CHECK (
    "expectedCount" >= 0
    AND "observedCount" >= 0
    AND "deliveredCount" >= "observedCount"
    AND "expectedCount" >= "deliveredCount"
    AND "unconfirmedCount" = ("expectedCount" - "deliveredCount")
  )
);

CREATE INDEX IF NOT EXISTS "attendance_summaries_finalizedAt_idx"
  ON public.attendance_summaries("finalizedAt");

CREATE TABLE IF NOT EXISTS public.attendance_decisions (
  id TEXT PRIMARY KEY,
  "registrationId" TEXT NOT NULL UNIQUE REFERENCES public.live_class_registrations(id) ON DELETE CASCADE,
  "classId" TEXT NOT NULL REFERENCES public.live_classes(id) ON DELETE CASCADE,
  "studentId" TEXT NOT NULL REFERENCES public.student_profiles(id) ON DELETE CASCADE,
  state TEXT NOT NULL DEFAULT 'pending_review',
  "evidenceSource" TEXT NOT NULL,
  "reasonCode" TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  "lastIdempotencyKey" TEXT,
  "reviewerUserId" TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  "decidedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "attendance_decisions_state_chk" CHECK (
    state IN ('pending_review', 'present', 'absent', 'excused')
  ),
  CONSTRAINT "attendance_decisions_revision_chk" CHECK (revision >= 1)
);

CREATE UNIQUE INDEX IF NOT EXISTS "attendance_decisions_classId_studentId_key"
  ON public.attendance_decisions("classId", "studentId");
CREATE INDEX IF NOT EXISTS "attendance_decisions_classId_state_idx"
  ON public.attendance_decisions("classId", state);
CREATE INDEX IF NOT EXISTS "attendance_decisions_studentId_idx"
  ON public.attendance_decisions("studentId");

CREATE TABLE IF NOT EXISTS public.attendance_decision_audits (
  id TEXT PRIMARY KEY,
  "decisionId" TEXT NOT NULL REFERENCES public.attendance_decisions(id) ON DELETE CASCADE,
  "registrationId" TEXT NOT NULL REFERENCES public.live_class_registrations(id) ON DELETE CASCADE,
  "previousState" TEXT,
  "newState" TEXT NOT NULL,
  "expectedRevision" INTEGER NOT NULL,
  "newRevision" INTEGER NOT NULL,
  "evidenceSource" TEXT NOT NULL,
  "reasonCode" TEXT NOT NULL,
  "actorUserId" TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  "providerName" TEXT,
  "idempotencyKey" TEXT,
  note TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "attendance_decision_audits_registrationId_createdAt_idx"
  ON public.attendance_decision_audits("registrationId", "createdAt");
CREATE INDEX IF NOT EXISTS "attendance_decision_audits_decisionId_createdAt_idx"
  ON public.attendance_decision_audits("decisionId", "createdAt");
