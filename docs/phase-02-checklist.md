# Phase 02 implementation checklist · 2026-12-31

## Phase 02.5 · Phase 02 locally complete

Phase 02.4 accepted. [All 17 fixes and verification](phase-02-completion.md) include ₹4,000 per student per semester, new-seat default only, existing amounts preserved. PostgreSQL 17.12 passed 65/65, mobile and desktop pricing passed, build and TypeScript passed, both audits clean. Cumulative recovery checkpoint SkillFlex-Phase-02-5.zip against 26a7135. Phase 01 remains PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED. Preserve the hosted gate and Phase 05 duplicate support-call risk. Await approval before Phase 03.

The checked entries below retain original defect descriptions for traceability. Earlier scope and stop instructions are historical.

## Phase 02.4 · Local verification passed

Phase 02.3 accepted. [P2-12, P2-13, P2-15 and P2-16](phase-02-4.md) corrected the lesson selector, playback metadata, lavender tokens and keyboard navigation. Local PostgreSQL suite 64/64, both Chromium layouts, TypeScript and production build passed. Both audits clean. Phase 01 remains PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED. Await Phase 02.5 approval for P2-17 and recovery packaging.

## Phase 02.3 · Local verification passed

Phase 02.2 accepted. [P2-11 and P2-14](phase-02-3.md) cover serialized capacity and server-driven switch eligibility. PostgreSQL 17.12 passed 62/62, desktop and mobile Chromium passed, build and TypeScript passed, both audits clean. Phase 01 remains PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED. Await Phase 02.4 scope approval. Package recovery at Phase 02.5.

Open Phase 02 items are P2-12, P2-13 and P2-15 through P2-17.

- [ ] Phase 05 · Prevent duplicate support-provider calls and related costs on concurrent retries. Verify one provider dispatch and one persisted reply per logical message.

## Phase 02.2 · Codex Cloud

The owner approved the highest finalized human evaluation per assignment and accepted current-mentor ownership after switching. P2-07 through P2-10 updates and verification are recorded in [Phase 02.2](phase-02-2.md). Phase 01 remains PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED. P2-11 through P2-17 remain open. Stop for owner review before Phase 02.3.

## Phase 02.1 · 2026-12-31 · Local verification passed

P2-01 through P2-06 implemented locally. This supersedes the planning notes below. Phase 01 remains PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED. Only one optional resubmission after the first human evaluation is published. Keep immutable attempts, original completion credit, current verified mentor authorization and one equal eligibility unit per distinct evaluation. Never infer missing legacy recordings or a final score rule.

Apply add-submission-attempts.sql transactionally after Phase 01 on disposable local fixtures only. Read the [implementation report](phase-02-1.md) for files, migration, commands and evidence. PostgreSQL 17.12 passed 54/54 tests and separate independent migration recovery. Two Chromium workflows, type checks, build and both zero-finding audits passed. Codex Cloud only. Keep P2-07 through P2-17 and the hosted backlog open. Stop for owner review of legacy handling and score policy before further work.

**Original planning record.** Phase 01 remains PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED. Use Codex Cloud and synthetic local PostgreSQL only. The [hosted backlog](hosted-verification-backlog.md) blocks release. Read [local results](local-security-review.md) separately.

Paths below use API = apps/api/src/modules, web = apps/web/src/features and schema = packages/db/prisma/schema.prisma. High means a security boundary, required business invariant or core workflow is at risk. Medium means misleading behavior or a material secondary workflow defect. Low means presentation or accessibility polish. Unchecked items are proposed work, not passing tests.

## 1. Submission lifecycle · first implementation slice

Step 9 reproduced repeated replacement and the missing second review. The remaining findings below are source-level observations unless a local check is explicitly named.

- [x] **High · P2-01 · Bound attempts atomically.** Schema Submission lines 266–285 allows one row per student and assignment. API submissions/routes.ts:35–51 upserts new media into that row without an attempt limit. Model two distinct immutable submitted attempts with a database uniqueness constraint on student, assignment and attempt number, a range check for 1–2 and transactional server enforcement. Keep a stable attempt ID and distinguish a retry of the same operation from new work. Accept only owned, ready, unexpired media. Prove the third distinct submission returns a stable conflict without changing history. Two competing second attempts produce exactly one new row. Failed uploads and idempotent retries consume no extra opportunity.
- [x] **High · P2-02 · Restore the human review queue.** API submissions/routes.ts:106–107 excludes rows with feedback. API feedback/routes.ts:33–34 rejects a second review on the reused ID. Schema Feedback.submissionId is unique. Keep uniqueness per attempt. Query the authorized mentor's pending attempts and bind feedback to the reviewed ID. Update web mentor-console/MentorQueuePage.tsx and ReviewPage.tsx. Accept original → human review → resubmit → second human review. The second attempt appears once, then leaves the queue. Concurrent duplicate feedback creates only one review. Never delete the first feedback or route grading to AI.
- [x] **High · P2-03 · Preserve recording and review history.** API feedback/routes.ts:86–116,127–147 follows the mutable submission media link. Historical feedback can point at replacement footage. Bind each attempt to its original media and retain text independently of media expiry. Review API media/access.ts and web feedback/FeedbackListPage.tsx. Verify the student sees both evaluations on their respective attempts, expired media cannot play, and former, pending, unrelated and revoked mentors cannot mint links. Assigned verified mentors across institutions retain authorized access. Retain current text visibility pending policy review.
- [x] **High · P2-04 · Equal compensation evidence.** Schema MentorProfile.ratePerSession describes sessions. Feedback records the author but the model lacks a per-attempt compensation ledger. Establish an idempotent record of each completed human evaluation keyed to its unique feedback, actual evaluator and applicable rate basis. Confirm the accounting source before adding a ledger. Both evaluations have equal compensation under the same rule, including after switching. No duplicate credit on retries. No invented rupee amounts or payment integration.
- [x] **Medium · P2-05 · Accurate student state and metrics.** web learn/AssignmentsPage.tsx:89, learn/LessonPage.tsx:158 and submit/RecordPage.tsx:128 offer another recording even after review. API curriculum/routes.ts:160–177,201–225 reads one row. API progress/service.ts:22,67 counts rows and reviews. Return current attempt, history, eligibility and remaining opportunities from the server. Distinguish local retakes from submitted attempts. Show zero remaining after number two on all entry points and after reload. A second attempt must not double completed assignments. Confirm score aggregation before changing averages.
- [x] **High · P2-06 · Migration and regression safety.** Existing rows lack a reliable overwrite count. Review schema, packages/db/prisma/add-security-audit.sql, tests/restricted-business.sql and tests/security.test.mjs. Inventory dependencies and old rows on synthetic fixtures. Rehearse additive migration, rollback, restore and replay. Backfill unambiguous records only. Flag reviewed/submitted mismatches and uncertain histories for reconciliation. Never invent missing original media or issue extra attempts implicitly. Update scoped grants, RLS, constraints and audits without exposing password columns or private schemas. Preserve at least all 53 regression cases and add the scenarios above.

## 2. Security and correctness

- [x] **High · P2-07 · Enforce publication visibility.** API curriculum/routes.ts filters published lists but lesson and assignment lookups at 82 and 152 use IDs. API submissions/routes.ts:24 checks existence only. Centralize visibility checks for tracks, lessons and assignments, retaining explicitly authorized preview and student history. Test unpublished IDs, unpublished parents, direct requests, lists, submission creation and published equivalents. Denied writes must leave no attempt. Confirm unpublish/history policy.
- [x] **High · P2-08 · Remove reusable demo credentials.** web auth/AuthPage.tsx:235 onward exposes shared examples in development. packages/db/prisma/seed.ts:14 uses a fixed value. The DEV guard worked in the local production bundle. No live exposure was verified. Remove inline password values and one-click credential injection, isolate demo creation behind a disposable database guard and use ephemeral local fixtures. Verify dev and release UI, built assets and seed source contain no reusable demo password. Keep any real credential reconciliation in the hosted backlog.
- [x] **High · P2-09 · Sanitize unexpected failures.** apps/web/src/lib/api.ts:56–68,115 forwards response snippets or raw messages. apps/api/src/app.ts:91,124 reflects some errors, while the database and unexpected 500 paths already have generic messages. API support/engine.ts:149 embeds upstream text and support/routes.ts logs the error object. Use allowlisted codes, localized messages and sanitized correlation IDs at each boundary. Preserve approved validation and cooldown guidance and Retry-After. Test synthetic upstream HTML, plain text, malformed JSON, plugin errors and sensitive canary strings. No stack, upstream body, credential, query or signed URL appears in UI, responses or logs. No hosted leak is claimed.
- [x] **Medium · P2-10 · Truthful support status.** API support/routes.ts:108–130 sets persisted=false on missing storage but promises the message was saved on provider failure. Gate that message on confirmed persistence and check support history responses. Test stored/unstored crossed with successful/failed replies and ensure users can retry without a false durability promise. Preserve planned multi-provider, multi-model architecture for its own phase.
- [x] **High · P2-11** Atomic seat admission for automatic matching and manual switches, including capacity edits and failed history rollback.

## 3. Navigation, policy and design

- [x] **Medium · P2-12** Language selector persists English, Hindi and Marathi without routing to the phrasebook.
- [x] **Medium · P2-13** List and detail show selected video language, fallback and recorded duration only when known.
- [x] **Medium · P2-14** Server eligibility, seven-day boundary, stale availability and free switching copy verified on mobile and desktop.
- [x] **Medium · P2-15** Replaced obsolete lavender token references. Static and rendered checks passed.
- [x] **Low · P2-16** Single named focusable lesson link verified by keyboard and touch.
- [x] **Medium · P2-17** Standard semester price applied to new seats. Historical amounts and unknowns preserved. No additional fee for a resubmission or mentor switch.

## Original decisions and exit criteria · superseded by the completion report

1. Before choosing the attempt state machine, confirm whether the one resubmission must wait for original feedback and how to handle previously overwritten rows. Recommend waiting for review so each submission receives a distinct evaluation. Confirm score aggregation and compensation accounting source.
2. Keep the implemented seven-day rule. Clarify whether forced reassignment or mentor revocation should ever bypass the cooldown. No exception or new limit is assumed.
3. Start with failing local tests for P2-01 and P2-02. Then implement the reviewed migration and workflow, re-test access, compensation and history, and work through the remaining items. Require zero unexpected skips, type checks, build, both audits, browser flows and an updated recovery patch. Hosted verification remains a separate release gate.
