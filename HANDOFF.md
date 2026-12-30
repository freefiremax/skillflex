# Phase 01 integration handoff — PARTIAL

**Hold merge and deployment.** Review branch phase-01-staging-security starts at 26a7135. Only the review branch is authorized for push. No Phase 02 work.

**Production boundary.** The owner confirmed on 2026-12-29 that `skillflex-staging` serves the live site. Do not connect to it or run any checks, migrations, restores or reversals there. Only use a separate database independently verified to have no live traffic, credentials, jobs or integrations.

**Step 1** — The isolated local rehearsal passed with 17 synthetic rows, lock and schema-conflict rollback, commit, reapplication, recovery clone and Prisma counter operations under a restricted role.

**Steps 2 and 3** — The initial read-only inspection of skillflex-staging found broad client grants and two missing tables. The live-connected database was observed with 31 baseline tables, RLS throughout and no client table or column grants. Both application migrations ran twice inside a transaction that was rolled back. Counts on all original tables stayed unchanged at 315 rows in total. See the [historical record](packages/db/prisma/staging/phase-01/README.md). Never replay the timestamped SQL on the updated project.

**Step 4** — The December 29 inspection found 329 rows, 89 valid indexes, 50 foreign keys, and neither pending application change. The Free plan was confirmed. No external backup or restore evidence is available. The connector used postgres. The actual API role and live impact are unknown. See [the correction](docs/phase-01-security.md#production-connection-confirmed-on-2026-12-29). The earlier Git bundle predates this correction.

**Step 5** — Supabase resumed kachra, which already had four unrelated public tables. A [private schema test](docs/phase-01-security.md#step-5--separate-supabase-rehearsal-on-2026-12-29) passed twice on PostgreSQL 17.11 with 17 synthetic rows and adapted schema references. The test schema was rolled back and its absence confirmed. No persistent SkillFlex setup was performed. The project was left active.

**Next action** — Verify recovery and restricted backend access using synthetic data in isolation. Do not run setup, seed, migrations or resets in the existing public schema. The owner should separately review existing error reports since December 28 for permission failures. Do not restore broad grants.

**Local evidence** — The reviewed tree contains 39 modified and 18 new files. The clean install and both audits passed with zero findings. All 24 app tests and one additional PostgreSQL migration test passed with no skips. Two Node processes shared default limits. The production bundle, TypeScript, Chromium simulated recording through feedback and plan, Cloudflare build, Worker dry run and adapter checks with absent secrets passed. The temporary database is not a project service. Recreate the two independent test schemas using the [test record](docs/phase-01-security.md#2-local-verification-on-2026-12-25).

**Open evidence** — Verify hosted RLS and database access, proxy headers across real instances, bucket privacy, direct uploads, signed expiry, retention, WebRTC and device behavior. Check prior grants and demo credentials. Confirm the shared-campus budget, enrollment risk, former-reviewer text and reassigned mentor history policies. See [the staging checklist and PR plan](docs/phase-01-security.md#5-hosted-verification-gates).
