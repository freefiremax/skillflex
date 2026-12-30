# Phase 01 — PARTIAL

**Production boundary.** The owner confirmed on 2026-12-29 that `skillflex-staging` serves the live site. Do not connect to it or run any checks, migrations, restores or reversals there. Only use a separate database independently verified to have no live traffic, credentials, jobs or integrations.

**Hold production rollout.** Review branch phase-01-staging-security is based on 26a7135. See the [review and test record](docs/phase-01-security.md).

| Batch | Status | Evidence and remaining work |
| --- | --- | --- |
| 01-A | IMPLEMENTED | Student and administrator login, strict enrollment, mentor approval, stale roles and revocation passed locally. P0 review existing admins, approve verified mentors and rotate demo secrets. |
| 01-B | PARTIAL | Local recording, playback, reassignment, feedback and lecture visibility passed. P0 verify private storage, object checks, retention and expiry with the selected live provider. |
| 01-C | COMPLETE for disabled route | Removed webhook. Repeated requests returned 404 and left data intact. No provider signature workflow is active. |
| 01-D | IMPLEMENTED | PostgreSQL throttling works across local instances. P0 verify trusted proxy headers, RLS and campus load in staging. |
| 01-E | LOCAL PASS | 24/24 tests plus 1/1 legacy migration test. Separate processes shared all default limits. TypeScript, production build, Chromium, Cloudflare build and dry run passed. Remote systems, WebRTC and physical devices unverified. |
| 01-F | LOCAL PASS | Starting 30 changed and 10 new files reviewed. Including staging records, 39 changed and 18 new. Clean npm ci and both npm audits passed with zero findings. Keep merge and deployment on hold. |
| Integration | BLOCKED | Isolated PostgreSQL recovery and reapplication passed. The earlier permissions and table changes persisted on a live-connected database. A separate rollback-only rehearsal passed on kachra with adapted schema references. See step 5. Persistent staging remains unverified. The two application migrations passed a repeated rollback-only rehearsal. Snapshot recovery, accounts, backend role, storage, scheduling and hosted proxy tests are pending. |

Step 1 passed locally on a separate PostgreSQL 19 cluster. Committed DDL, two rollback paths, recovery clone, repeat application and restricted API role checks passed. Step 2 found 24 of 29 public tables without RLS and writable by both client roles. Step 3 restricted client access and enabled RLS across all 31 baseline tables. The total was 315 immediately after the rehearsal and 329 during a later read-only check. The difference does not establish its cause. The application migrations remain pending. See section 3 for the rehearsal and recovery gates. No Phase 02 work.
