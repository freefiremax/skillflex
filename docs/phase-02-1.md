# Phase 02.1 · Assignment attempts

## Ownership review before implementation

The queue uses active mentor_assignments. Feedback writes require the current verified mentor. Media access requires ownership or current assignment. Preserve all three, including cross-institutional assignments. A switch transfers pending work and future reviews to the new active mentor. It never transfers authorship or compensation. The former author retains existing feedback text access but cannot issue new recording links. Lock the active relationship during finalization so a concurrent switch cannot invalidate the authorization between check and commit. Keep the seven-day switch policy unchanged.

A finalized human review is the transaction publishing feedback to the student's history and marking the attempt reviewed. No read receipt is required. Both qualify equally. No final score selection was authorized. Existing averages across individual evaluations remain descriptive only.

## Implementation and scope

**Phase 02.1 locally verified. Phase 01 remains PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED.** No hosted actions, payouts, pricing changes, production access, commits or Phase 02.2. Semester price remains ₹4,000. The existing fixture price discrepancy belongs to P2-17.

| Student state | Current API phase | Allowed action |
|---|---|---|
| No submission | available | Submit original |
| Original awaiting human review | first_pending | View history only |
| Original reviewed and feedback published | resubmission_available | Already complete. Optionally submit once more |
| Second attempt awaiting human review | second_pending | Complete. View history only |
| Second review published | final_reviewed | Complete. Both reviews available |
| Unreconciled legacy snapshot | legacy_review | Preserve access to history. No new attempt or evaluation until reviewed |

POST /api/submissions accepts attempt 1 or 2. Omission means original for old clients. A stale original request cannot silently spend the second opportunity. Attempts 0 or 3 fail validation. Early, reused-media and duplicate attempts conflict. Unique student/assignment/attempt indexing resolves concurrent creates. A database trigger checks original feedback and reviewed state before attempt two. Status transitions use conditional updates. Opening a stale mentor page cannot revert a completed review. The feedback transaction checks the active verified assignment under row locks, conditionally claims pending work, then inserts one feedback row. Any failure rolls back both actions.

Each attempt keeps a separate ID, immutable recording association, submission time, note, status and feedback. Existing privacy rules still govern playback, consent withdrawal and recording expiry. Expiry can make older footage unavailable. Relevant existing audit history and attribution remain intact. There is no new synthetic audit trail or AI grader.

**Compensation.** public.evaluation_eligibility is a restricted security-invoker view over durable finalized feedback. Each unique feedback ID contributes one unit to its actual reviewer. Both attempts reference the original submission ID as the shared rate_group. Future accounting must resolve one rate per group and deduplicate on feedback_id. There is no currency rate, payout operation or independent payment ledger. The projection depends on retaining its source rows. Reconcile legacy claims and define accounting retention before any source deletion or payout integration.

**Progress.** Count one original per student and assignment for effort, one reviewed original for completion, level gates, roster and review rate. A pending second attempt leaves credit intact. Both human reviews contribute practice guidance. Weekly plan items already deduplicate by title. Repeated ticks on the same normalized task across versions of the same week now count once. Streaks still measure days active. The historical normalized rubric and criterion averages summarize all evaluation samples, so a twice-reviewed task can contribute two samples. No final assignment score has been selected. Owner decision needed before any latest, highest or other final-score policy.

## Migration and reconciliation

Use packages/db/prisma/add-submission-attempts.sql after Phase 01, as a reviewed operator inside a transaction. Do not run against hosted infrastructure. The script locks submissions, adds attempt and legacyReview, builds the new unique index before removing the old one, adds a range constraint and trigger and defines the operator view. It does not rewrite old recordings or feedback. Review lock duration, existing indexes, default ACLs and client grants before any future deployment. Prisma generation alone does not install these invariants.

All pre-migration rows occupy slot 1 with legacyReview=true because old replacements had no attempt counter. Slot 1 is a technical reservation and does not prove an original survived. Flag any feedback on a pending submission, feedback predating the current submission time, missing footage or a reviewed row lacking feedback. Even a consistent row can have been replaced before review. This read-only operator query classifies records without exposing recordings.

```sql
SELECT s.id,
 CASE WHEN f.id IS NOT NULL AND (s.status <> 'reviewed' OR f."createdAt" < s."submittedAt")
      THEN 'possible prior overwrite'
      WHEN s."mediaId" IS NULL OR (s.status='reviewed' AND f.id IS NULL)
      THEN 'incomplete evidence'
      ELSE 'verify prior attempt count' END AS review
FROM public.submissions s LEFT JOIN public.feedback f ON f."submissionId"=s.id
WHERE s."legacyReview";
```

Require independent records and authorized operator reconciliation before clearing a flag. Preserve uncertain records and withhold eligibility pending review. No lost recording can be reconstructed from this migration. Keep the runtime unable to set the legacy flag or overwrite media, timestamps, note or attempt. Review the actual hosted role separately. Never apply tests/restricted-business.sql outside the disposable fixture. Revert uncommitted DDL by rollback. After accepting second attempts, restoring the old unique index would lose valid history. Recover independently from backup and reconcile new writes before any approved cutover.

## Files and reproduction

- Database and shared validation in packages/db/prisma/schema.prisma, packages/db/prisma/add-submission-attempts.sql and packages/shared/src/contracts/index.ts.
- Under apps/api/src/modules, submissions/lifecycle.ts and routes.ts, curriculum/routes.ts, feedback/routes.ts, consent/routes.ts, mentorship/health.ts, orgs/routes.ts and progress/routes.ts and service.ts.
- Under apps/web/src/features, submit/attempts.ts and RecordPage.tsx, learn/AssignmentsPage.tsx and LessonPage.tsx, feedback/FeedbackListPage.tsx, mentor-console/MentorQueuePage.tsx and ReviewPage.tsx. Narrow control wrapping in apps/web/src/styles/global.css.
- tests/security.test.mjs, business-boundaries.test.mjs, restricted-business.sql, local-regression.mjs, legacy-baseline.sql and attempt-recovery.sh. Baseline SQL was generated from commit 26a7135 using Prisma 6.19.3. Project memory and checklist link to this report.

Run in a clean Codex Cloud shell without database credentials. The local runner requires a non-root Linux user and local PostgreSQL binaries with pgcrypto. The recovery script requires the existing postgres:17 image, never pulls it and creates two disposable containers with networking disabled.

```bash
npm run db:generate
node tests/local-regression.mjs /tmp/p21/node_modules/@embedded-postgres/linux-x64/native/bin
bash tests/attempt-recovery.sh
npm run typecheck
npm run build
npm audit --omit=dev --json
npm audit --json
git diff --check
```

The PG17.12 binary package @embedded-postgres/linux-x64@17.12.0-beta.19 was installed under /tmp/p21 only. Alternatively pass a compatible PostgreSQL 17 bin directory to the runner.

## Results · 2026-12-31 UTC

- 54/54 local tests passed with zero skipped, canceled or failed. Main 31, restricted permissions 1, prior migration 1, auth and audit 21. All 53 previous cases retained. Added a race and bounds case and extended existing switched-mentor and permission tests. Verified original preservation, concurrent second submissions and evaluation retries, role denial, compensation units, equal rate group, original credit, weekly plan ticks and institutional totals.
- The first run rejected inserts because Prisma tried to write an operator-only default. Using a database-generated default resolved that failure without broadening grants. The first mobile check found header overflow. Wrapping controls corrected it.
- Separate local Docker PG17.12 migration rehearsal passed twice with two synthetic legacy records and two feedback associations, including a stale pending/feedback mismatch. A custom-format dump restored into a second offline PG17.12 instance. Schema dump, constraint checks and selected historical values matched. Archive SHA-256 9fd92541fa719c7e8fc35287879b9114d8571756fba64bc4f51be92fb1515cbe. Temporary archive, containers, sockets, test clusters and test media were removed. This recovery exercise covered the submission migration on the public baseline. It does not certify hosted backup recovery.
- Chromium via Playwright at 390×850 and 1366×850 passed two complete local workflows. Separate synthetic student and mentor sign-ins, simulated camera and microphone, real local uploads, pending-state checks, queue review, human-interface feedback submission, optional second attempt, both playback starts and both feedback entries. These are browser automation results, not live humans or physical devices. The green test frames are Chromium-generated. Cross-institution switching and concurrent requests were tested through Fastify injection. No hosted services were involved.
- TypeScript across four workspaces and production build passed. Nonblocking Vite annotation and bundle warnings remain. Both npm audits returned zero findings. The cumulative recovery kit uses an isolated Git index and checks each reconstructed file and mode against the workspace.

## Next action

Stop for review. Keep P2-07 through P2-17 open. Confirm final-score requirements and the authorized legacy reconciliation process. The [hosted backlog](hosted-verification-backlog.md) remains a mandatory gate. No Phase 02.2 work has begun.
