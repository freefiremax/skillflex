# Mandatory hosted release gate · deferred

## Phase 03 · COMPLETE — LOCAL VERIFIED

03.2 accepted. [03.3 changes, commands and results](phase-03-completion.md) cover room authorization before capture and media exchange, attendance concurrency and gates, recording recovery and termination. PostgreSQL 17.12 passed 76/76. Both Chromium layouts received audio and video via local signaling and TURN/TCP with synthetic devices. Build and TypeScript passed. Both audits reported zero findings. Cumulative checkpoint SkillFlex-Phase-03.zip against 26a7135. Await approval before Phase 04.

Phase 01 remains PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED. Keep all release gates, legacy membership and account reconciliation, historical submission review and Phase 05 support dispatch risk. No attendance rollout.

- [ ] Validate PeerJS signaling ownership, peer impersonation resistance, revocation latency, real network reconnection, NAT and TURN readiness. Verify audio, camera, background tabs, screen sharing, touch navigation and termination on physical devices.
- [ ] Repeat restricted-role enrollment races, four-minute attendance and gate checks, delayed finalization, private recording publication, recovery and retention on separately approved isolated staging. Do not enable disabled features.

## Phase 03.2 · Local verification passed

03.1 accepted. [College and platform results](phase-03-2.md) cover enrollment, institution isolation, reporting scales, operator-only mentor approval and responsive queues. PostgreSQL 17.12 passed 72/72, Chromium passed at 390 and 1366 px, typecheck and build passed, both audits clean. Reconcile ambiguous memberships before relying on seat and roster comparisons. Phase 01 remains PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED. Await [03.3 approval](phase-03-checklist.md). Package recovery at Phase 03 completion only.

- [ ] Repeat two-college isolation, membership revocation, enrollment races, report and seat reconciliation and mentor approval checks on isolated hosted staging before release.

## Phase 03.1 · Local verification passed

Phase 02 accepted as COMPLETE — LOCAL VERIFIED. [Lifecycle results](phase-03-1.md) cover complete human reviews, concurrent weekly plans, retained checkmarks and refreshed queues. PostgreSQL 17.12 passed 67/67, both Chromium layouts passed, TypeScript and build passed, both audits clean. Phase 01 remains PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED. Wait for [03.2 approval](phase-03-checklist.md). Package recovery only at Phase 03 completion.

- [ ] After approval, exercise concurrent plan creation and edits across pooled instances, rejected incomplete reviews, retained checkmarks, storage retry and role changes on hosted synthetic accounts.

## Phase 02.5 · Phase 02 locally complete

Phase 02.4 accepted. [All 17 fixes and verification](phase-02-completion.md) include ₹4,000 per student per semester, new-seat default only, existing amounts preserved. PostgreSQL 17.12 passed 65/65, mobile and desktop pricing passed, build and TypeScript passed, both audits clean. Cumulative recovery checkpoint SkillFlex-Phase-02-5.zip against 26a7135. Phase 01 remains PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED. Preserve the hosted gate and Phase 05 duplicate support-call risk. Await approval before Phase 03.

- [ ] After staging approval, record the prior default and rehearse set-semester-price.sql and reversal on synthetic subscriptions. Confirm price-write restrictions, historical amounts, trial defaults and college admin display. Verify no switch or resubmission fee.

## Phase 02.4 · Local verification passed

Phase 02.3 accepted. [P2-12, P2-13, P2-15 and P2-16](phase-02-4.md) corrected the lesson selector, playback metadata, lavender tokens and keyboard navigation. Local PostgreSQL suite 64/64, both Chromium layouts, TypeScript and production build passed. Both audits clean. Phase 01 remains PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED. Await Phase 02.5 approval for P2-17 and recovery packaging.

- [ ] On separately approved staging, verify private lesson playback and fallback against real storage with synthetic media. Check language tags against the audio, duration, missing assets, expired grants and keyboard/touch navigation.

## Phase 02.3 · Local verification passed

Phase 02.2 accepted. [P2-11 and P2-14](phase-02-3.md) cover serialized capacity and server-driven switch eligibility. PostgreSQL 17.12 passed 62/62, desktop and mobile Chromium passed, build and TypeScript passed, both audits clean. Phase 01 remains PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED. Await Phase 02.4 scope approval. Package recovery at Phase 02.5.

- [ ] On separately approved staging, race automatic and manual seat allocation across API instances via Supavisor with the restricted role. Confirm transaction locks, capacity edits, verification withdrawal, rollback, cooldown timestamps, stale tabs, pending queue transfer and historical attribution.

## Phase 02.2 · Codex Cloud

The owner approved the highest finalized human evaluation per assignment and accepted current-mentor ownership after switching. P2-07 through P2-10 updates and verification are recorded in [Phase 02.2](phase-02-2.md). Phase 01 remains PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED. P2-11 through P2-17 remain open. Stop for owner review before Phase 02.3.

- [ ] Rehearse support idempotency migration and its restricted grants on staging with synthetic requests. Verify persistence outage and retry, published content boundaries, compatible error envelopes and sanitized logs. Review and revoke any surviving shared demo access through the approved account procedure. Confirm highest-attempt scoring across deployed student and institutional views.

Phase 01 is PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED. No deployment or final readiness approval until all items pass and the owner reviews the evidence. Resume only on owner direction. All boxes are open. Prior observations are historical. Use the [detailed controls](SkillFlex-Hosted-Security-Checklist.md), [Step 11.4 report](SkillFlex-Phase-01-Step-11-4.md), [migration order](SkillFlex-Hosted-Migration-Report.md) and [permission matrix](SkillFlex-Hosted-Database-Permission-Matrix.md). Reconcile later Phase 02 schema changes before executing.

- [ ] Verify Supabase Free Mumbai staging sjfhiemzegdrvgnpxefk before every hosted write. Last observed kachra. Confirm endpoints, retired resources, empty baseline and ledger, no unrelated integrations or live traffic. Production gpasfonvmtwokmnnuyki is excluded even for reads.
- [ ] Owner replaces disclosed staging password securely. Review legacy access, API keys, Auth, redirects, hooks, Realtime, Data API and credential consumers. Never use chat credentials. Reconcile privileged identities through authorized separate review without automatic approvals.
- [ ] Verify direct and Supavisor session TCP 5432, trusted TLS chain, hostname and negative certificate controls, authenticated identity, PostgreSQL 17, Prisma, timeouts, limits and pooling. The previous connector TLS success is insufficient.
- [ ] Demonstrate separate preflight, migration, restricted runtime and backup logins and independent restore destination. Verify grants, role assumption, creator defaults and no runtime owner or RLS bypass before migrations.
- [ ] Obtain recoverable pre-change backup, review ledger and schema delta, rehearse rollback and recovery. Apply reviewed migrations transactionally only after authorization. Check checksums, indexes, constraints, pgcrypto, private schema owners, functions and triggers. No reset, developer seed, retirement replay or test-only grants.
- [ ] Verify RLS, column restrictions, anonymous and authenticated Data API denials, synthetic admin/student/mentor workflows, cross-institution assignments, switching, human review, approval authority, failed writes, session revocation and distributed rate limits across instances and restarts.
- [ ] Verify durable audit integrity, permission denials, transactional failure, redaction and owner-approved retention. Independently restore encrypted staging export on separate PG17 and compare schema, grants, rows, sessions and audits. Record provider-managed gaps.
- [ ] Verify private media provider, bucket access, signed upload/playback, expiration, withdrawal, former mentor denial, deletion, retention jobs, backups and recovery.
- [ ] Obtain separate approval before hosted frontend/backend setup. Verify isolated builds, secrets, CORS, trusted proxy and abusive traffic controls, disabled webhooks, WebRTC, job ownership, browser and mobile workflows.
- [ ] Record dated sanitized evidence per check, test counts, gaps, cleanup and owner sign-off before any production decision. No paid services or production access authorized.
