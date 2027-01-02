-- Run as migration operator inside one transaction after Phase 01.
-- Existing records are unverified snapshots. Do not infer remaining entitlement.
LOCK TABLE public.submissions IN ACCESS EXCLUSIVE MODE;
ALTER TABLE public.submissions
  ADD COLUMN IF NOT EXISTS attempt integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "legacyReview" boolean NOT NULL DEFAULT true;
ALTER TABLE public.submissions ALTER COLUMN "legacyReview" SET DEFAULT false;
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.submissions'::regclass AND conname='submission_attempt_range') THEN
    ALTER TABLE public.submissions ADD CONSTRAINT submission_attempt_range
      CHECK (attempt IN (1,2) AND (attempt=1 OR NOT "legacyReview"));
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS "submissions_assignmentId_studentId_attempt_key"
  ON public.submissions ("assignmentId","studentId",attempt);
DROP INDEX IF EXISTS public."submissions_assignmentId_studentId_key";

CREATE OR REPLACE FUNCTION public.guard_submission_attempt() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    IF (NEW.attempt,NEW."studentId",NEW."assignmentId",NEW."submittedAt",NEW.note)
       IS DISTINCT FROM (OLD.attempt,OLD."studentId",OLD."assignmentId",OLD."submittedAt",OLD.note)
       OR (NEW."mediaId" IS DISTINCT FROM OLD."mediaId" AND NEW."mediaId" IS NOT NULL)
       OR (OLD.status='reviewed' AND NEW.status<>'reviewed') THEN
      RAISE EXCEPTION 'Attempt history is immutable' USING ERRCODE='23514';
    END IF;
  ELSIF NEW.attempt=2 AND NOT EXISTS (
    SELECT FROM public.submissions s JOIN public.feedback f ON f."submissionId"=s.id
    WHERE s."assignmentId"=NEW."assignmentId" AND s."studentId"=NEW."studentId"
      AND s.attempt=1 AND s.status='reviewed' AND NOT s."legacyReview"
      AND NEW."mediaId" IS NOT NULL AND NEW."mediaId" IS DISTINCT FROM s."mediaId"
  ) THEN
    RAISE EXCEPTION 'Original review required' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_submission_attempt() FROM PUBLIC;
DROP TRIGGER IF EXISTS guard_submission_attempt ON public.submissions;
CREATE TRIGGER guard_submission_attempt BEFORE INSERT OR UPDATE ON public.submissions
FOR EACH ROW EXECUTE FUNCTION public.guard_submission_attempt();

-- Operator-only projection. One durable feedback primary key = one eligibility.
-- The original attempt identifies the common rate basis, even across switches.
CREATE OR REPLACE VIEW public.evaluation_eligibility WITH (security_invoker=true) AS
 SELECT f.id AS feedback_id, f."mentorId" AS evaluator_id, s.id AS submission_id,
        s.attempt, original.id AS rate_group, 1 AS units, f."createdAt" AS evaluated_at
 FROM public.feedback f JOIN public.submissions s ON s.id=f."submissionId"
 JOIN public.submissions original ON original."studentId"=s."studentId"
   AND original."assignmentId"=s."assignmentId" AND original.attempt=1
 WHERE s.status='reviewed' AND NOT s."legacyReview";
REVOKE ALL ON public.evaluation_eligibility FROM PUBLIC;
DO $$ DECLARE r text;
BEGIN
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','skillflex_auth_api') LOOP
    EXECUTE format('REVOKE ALL ON public.evaluation_eligibility FROM %I',r);
    EXECUTE format('REVOKE ALL ON FUNCTION public.guard_submission_attempt() FROM %I',r);
  END LOOP;
END $$;
