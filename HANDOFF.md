# Phase 01 integration handoff — PARTIAL

**Hold merge and deployment.** Review branch phase-01-staging-security starts at 26a7135. No production database access, real account changes or Phase 02 work.

**Step 1** — The isolated local rehearsal passed with 17 synthetic rows, lock and schema-conflict rollback, commit, reapplication, recovery clone and Prisma counter operations under a restricted role.

**Steps 2 and 3** — The initial read-only inspection of skillflex-staging found broad client grants and two missing tables. Staging now has 31 baseline tables, RLS throughout and no client table or column grants. Both application migrations ran twice inside a transaction that was rolled back. Counts on all original tables stayed unchanged at 315 rows in total. See the [staging record](packages/db/prisma/staging/phase-01/README.md). Never replay the timestamped SQL on the updated project.

**Next action** — Confirm managed backup recovery into isolation with the staging owner and identify the actual Fastify database role. Verify backend operations using that role and check client denial. A non-owner role without RLS bypass needs a reviewed backend policy on auth_limits. Keep both application migrations on hold pending these checks and cutover authorization. Never run setup, seed, reset or db push on this project.

**Local evidence** — The reviewed tree contains 39 modified and 18 new files. The clean install and both audits passed with zero findings. All 24 app tests and one additional PostgreSQL migration test passed with no skips. Two Node processes shared default limits. The production bundle, TypeScript, Chromium simulated recording through feedback and plan, Cloudflare build, Worker dry run and adapter checks with absent secrets passed. The temporary database is not a project service. Recreate the two independent test schemas using the [test record](docs/phase-01-security.md#2-local-verification-on-2026-12-25).

**Open evidence** — Verify hosted RLS and database access, proxy headers across real instances, bucket privacy, direct uploads, signed expiry, retention, WebRTC and device behavior. Check prior grants and demo credentials. Confirm the shared-campus budget, enrollment risk, former-reviewer text and reassigned mentor history policies. See [the staging checklist and PR plan](docs/phase-01-security.md#5-hosted-verification-gates).
