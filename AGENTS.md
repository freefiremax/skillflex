# SkillFlex maintenance

## Phase 03 · COMPLETE — LOCAL VERIFIED

03.2 accepted. [03.3 changes, commands and results](docs/phase-03-completion.md) cover room authorization before capture and media exchange, attendance concurrency and gates, recording recovery and termination. PostgreSQL 17.12 passed 76/76. Both Chromium layouts received audio and video via local signaling and TURN/TCP with synthetic devices. Build and TypeScript passed. Both audits reported zero findings. Cumulative checkpoint SkillFlex-Phase-03.zip against 26a7135. Await approval before Phase 04.

Phase 01 remains PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED. Keep all release gates, legacy membership and account reconciliation, historical submission review and Phase 05 support dispatch risk. No attendance rollout.

## Phase 03.2 · Local verification passed

03.1 accepted. [College and platform results](docs/phase-03-2.md) cover enrollment, institution isolation, reporting scales, operator-only mentor approval and responsive queues. PostgreSQL 17.12 passed 72/72, Chromium passed at 390 and 1366 px, typecheck and build passed, both audits clean. Reconcile ambiguous memberships before relying on seat and roster comparisons. Phase 01 remains PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED. Await [03.3 approval](docs/phase-03-checklist.md). Package recovery at Phase 03 completion only.

## Phase 03.1 · Local verification passed

Phase 02 accepted as COMPLETE — LOCAL VERIFIED. [Lifecycle results](docs/phase-03-1.md) cover complete human reviews, concurrent weekly plans, retained checkmarks and refreshed queues. PostgreSQL 17.12 passed 67/67, both Chromium layouts passed, TypeScript and build passed, both audits clean. Phase 01 remains PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED. Wait for [03.2 approval](docs/phase-03-checklist.md). Package recovery only at Phase 03 completion.

## Phase 02.5 · Phase 02 locally complete

Phase 02.4 accepted. [All 17 fixes and verification](docs/phase-02-completion.md) include ₹4,000 per student per semester, new-seat default only, existing amounts preserved. PostgreSQL 17.12 passed 65/65, mobile and desktop pricing passed, build and TypeScript passed, both audits clean. Cumulative recovery checkpoint SkillFlex-Phase-02-5.zip against 26a7135. Phase 01 remains PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED. Preserve the hosted gate and Phase 05 duplicate support-call risk. Await approval before Phase 03.

## Phase 02.4 · Local verification passed

Phase 02.3 accepted. [P2-12, P2-13, P2-15 and P2-16](docs/phase-02-4.md) corrected the lesson selector, playback metadata, lavender tokens and keyboard navigation. Local PostgreSQL suite 64/64, both Chromium layouts, TypeScript and production build passed. Both audits clean. Phase 01 remains PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED. Await Phase 02.5 approval for P2-17 and recovery packaging.

## Phase 02.3 · Local verification passed

Phase 02.2 accepted. [P2-11 and P2-14](docs/phase-02-3.md) cover serialized capacity and server-driven switch eligibility. PostgreSQL 17.12 passed 62/62, desktop and mobile Chromium passed, build and TypeScript passed, both audits clean. Phase 01 remains PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED. Await Phase 02.4 scope approval. Package recovery at Phase 02.5.

## Phase 02.2 · Codex Cloud

The owner approved the highest finalized human evaluation per assignment and accepted current-mentor ownership after switching. P2-07 through P2-10 updates and verification are recorded in [Phase 02.2](docs/phase-02-2.md). Phase 01 remains PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED. P2-11 through P2-17 remain open. Stop for owner review before Phase 02.3.

## Phase 02.1 · 2026-12-31 · Local verification passed

P2-01 through P2-06 implemented locally. This supersedes the planning notes below. Phase 01 remains PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED. Only one optional resubmission after the first human evaluation is published. Keep immutable attempts, original completion credit, current verified mentor authorization and one equal eligibility unit per distinct evaluation. Never infer missing legacy recordings or a final score rule.

Apply add-submission-attempts.sql transactionally after Phase 01 on disposable local fixtures only. Read the [implementation report](docs/phase-02-1.md) for files, migration, commands and evidence. PostgreSQL 17.12 passed 54/54 tests and separate independent migration recovery. Two Chromium workflows, type checks, build and both zero-finding audits passed. Codex Cloud only. Keep P2-07 through P2-17 and the hosted backlog open. Stop for owner review of legacy handling and score policy before further work.

## 2026-12-31 · Codex Cloud only

**Phase 01 PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED.** This supersedes earlier next steps. Supabase staging sjfhiemzegdrvgnpxefk remains reserved. No production access. Antigravity and GitHub Actions execution plans are canceled. Preserve both backup ZIPs. The [hosted release gate](docs/hosted-verification-backlog.md) is mandatory before deployment or final readiness.

Miniflare now uses ws 8.23.4. All 53 local cases, type checks, production build and both audits passed. See [commands and evidence](docs/local-security-review.md). Phase 02 is authorized. [Audit and checklist](docs/phase-02-checklist.md) delivered before code changes. Next, test the one-resubmission limit and second human evaluation locally. Clarify timing before implementation. Preserve seven-day switching, cross-institution access, equal evaluation compensation, ₹4,000 per student per semester, multilingual lavender UI and the future AI architecture.

Before each task read AGENTS.md, PROJECT_CONTEXT.md, PROJECT_STATUS.md, HANDOFF.md and CHANGELOG.md. Update relevant memory with changes, paths, commands, results, decisions, blockers and next action after each task. Verify a cumulative recovery patch against 26a7135. Use synthetic local PostgreSQL only until hosted work resumes.

Step 10 requires packages/db/prisma/add-security-audit.sql after add-auth-sessions.sql. Read the Step 10 runbook for the two private roles and guarded local suites. Keep verified mentor decisions with named database operators only. Use transaction-local structured reasons and preserve fail-closed triggers. Never give audit ownership, table access or reader membership to the runtime. Do not reuse developer seed data on shared systems.

For Step 9 regression, use the isolated socket-only fixture instructions in docs/phase-01-security.md. SF_LOCAL_FIXTURES=1 separates the synthetic operator from the restricted sf9 API client. Never apply tests/restricted-business.sql to shared or hosted databases. Run tests/business-boundaries.test.mjs separately. The service profile relies on API actor checks and cannot establish database tenant isolation.

**Production boundary.** The owner confirmed on 2026-12-29 that `skillflex-staging` serves the live site. Do not connect to it or run any checks, migrations, restores or reversals there. Only use a separate database independently verified to have no live traffic, credentials, jobs or integrations.

The staging project reference is sjfhiemzegdrvgnpxefk and the current display name is kachra. Step 11.3 retired its four obsolete public tables after verified independent recovery. Confirm the reference before any staging action. A display rename, hosted settings review and scoped credentials remain open. Never seed, reset, deploy or apply SkillFlex migrations until the corresponding staging work is explicitly approved.

Read PROJECT_CONTEXT.md, PROJECT_STATUS.md, HANDOFF.md and the newest CHANGELOG.md entries before resuming. Check branch and local changes. Keep security decisions and test evidence current. Use an isolated test database. Never run the destructive seed or reset against shared data. Preserve human assessment, the cross-college mentor pool, seven-day switching and four-minute attendance.

For Phase 01, consult docs/phase-01-security.md before integration. The application suite requires NODE_ENV=test and matching local TEST_DATABASE_URL and DATABASE_URL. Run tests/migrations.test.mjs separately with MIGRATION_TEST_DATABASE_URL pointing to the disposable pre-change phase_migrations database. A skipped database suite does not establish readiness. Never record secrets or signed links in project memory.

Session verification now requires packages/db/prisma/add-auth-sessions.sql after both earlier Phase 01 scripts. Read the Step 8 prerequisites in docs/phase-01-security.md. Use separate migration and runtime roles. Never grant the function owner to the runtime or expose sf_auth. Run tests/auth-sessions.test.mjs separately using AUTH_TEST_ADMIN_URL only on an isolated socket-only disposable cluster with the dedicated phase8_auth template. Account changes invalidate sessions. Obtain fresh tokens through login in tests.

## Token efficiency

Use current project memory as the starting point for each task. Read the required memory files, then inspect the source and references directly relevant to the change. Reuse verified findings and avoid repeating repository scans, context summaries and file reads.

Make targeted edits and run focused tests during implementation. Run full regression and other mandatory verification at batch checkpoints. Generate cumulative recovery packages at major checkpoints. Keep reports concise and cover changes, test results, blockers and the next action. Apply this policy throughout the remaining SkillFlex phases, with correctness, security and mandatory verification taking precedence.

## Native agent execution

- Select `gpt-6.3-astra` with medium reasoning for the coordinator when the Cloud task model picker exposes that combination. Use Astra with high reasoning for security-critical decisions that warrant escalation. If the active coordinator cannot change settings, use the available native Astra High reviewer for a narrowly scoped review when useful, or use the closest available native configuration and report the limitation.
- Default to one agent for small tasks. Delegate only independent work that materially improves speed or quality. Use native subagents with `gpt-6.2-sol` and high reasoning for complex implementation or medium for simple tasks. Check the native model catalog when availability is uncertain. If an override is unavailable, use the inherited native model and the closest supported reasoning level.
- Keep at most two concurrent workers by default. Use a third only with a concrete justification. Give each worker a narrow deliverable and only the context and paths it needs. Avoid duplicate scans, context loading and tests. Assign nonoverlapping edit ownership and prohibit nested delegation.
- The coordinator integrates changes, conducts the final review, runs full regression checks at batch checkpoints and maintains project memory. Keep handoffs and reports concise. Balance token use and execution time with correctness and verification.
- Repository instructions express the model preference. The coordinator model is selected through the host, and workers receive supported per-spawn model and reasoning overrides. Preserve all existing SkillFlex restrictions. Use native Codex capabilities without external orchestration frameworks or paid API services.
