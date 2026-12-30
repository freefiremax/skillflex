# SkillFlex Phase 01 historical database record

**Production boundary.** The owner confirmed on 2026-12-29 that `skillflex-staging` serves the live site. Do not connect to it or run any checks, migrations, restores or reversals there. Only use a separate database independently verified to have no live traffic, credentials, jobs or integrations.

**Partial. Keep production and merge on hold.** This branch records the database work against base `26a7135`. Application changes and their dependency lockfile are included for review. Do not deploy this branch. The Vercel configuration disables Git deployments for the named review branch.

## Changes on 2026-12-28

Supabase confirmed the operator-designated project `skillflex-staging` in ap-south-1 on PostgreSQL 17.6. The permissions and new tables persisted on this live-connected database. The application migrations and synthetic writes were rolled back.

| Supabase migration | Effect |
| --- | --- |
| 20261228073004 | Revoked client table grants on 29 reviewed tables, enabled RLS throughout and removed postgres default client grants on future public tables. Checked rollback of original ACLs and RLS settings before applying. |
| 20261228074152 | Restored battle_attempts and support_messages from the definitions in add-battle-attempts.sql and add-support-messages.sql. Restricted access within the same transaction. |

The timestamped files record **already applied** operations. Do not replay them on the current database. They each require a single transaction on an equivalent staging copy and expect a specific earlier schema and grant state. Independently verify the project reference because a database name cannot distinguish projects. Never run setup, db push, reset or demo seed on this instance.

## Checks performed

- All 31 expected table names were present. The restored tables had two primary keys, two cascading foreign keys and five valid indexes including the primary keys. The rollback rehearsal rejected orphan inserts. The original 29 table counts were unchanged, totaling 315 rows. Individual row contents were not compared.
- Both client roles had zero table and column grants. All 31 tables had RLS enabled. Supabase reported informational RLS-without-policy findings and no critical security findings. Direct client access is intentionally denied. Keep private application access behind the backend.
- Both postgres and service_role retained SELECT, INSERT, UPDATE and DELETE privileges on all 31 tables. In a rolled-back transaction the postgres connection created a synthetic disabled identity and profile, wrote and read one record in each restored table, and verified client-role read denial. The new tables were empty afterwards. The deployed Fastify instance and external Data API were not tested.
- Both Phase 01 scripts matched the original SHA-256 digests. They ran twice in one transaction. All three existing mentors defaulted to unverified during testing. A test counter survived repeat application. Rollback removed the approval column, counter table and expiry index. Only the two timestamped changes persist.

## Rollback checks for a different isolated environment only

Run the read-only preflight.sql first and check the effective role and target independently. Use a dedicated staging-only session during a quiet window. Confirm the expected 31-table baseline, the absence of both pending changes and the backend role. These tests temporarily take locks. Use a fresh psql process per file from this directory with a securely configured staging service.

```sh
psql -X -v ON_ERROR_STOP=1 "service=isolated_skillflex_test" -f check-backend.sql
psql -X -v ON_ERROR_STOP=1 "service=isolated_skillflex_test" -f rehearse.psql
```

The service name is an example. The psql runner includes the two reviewed scripts using paths relative to itself. The hosted test executed the equivalent expanded SQL through Supabase. Both tests end with ROLLBACK. On failure disconnect to abort the open transaction. Never run selected fragments in autocommit mode.

## Outstanding release gates

Verify the actual deployment role and managed backup recovery with the database owner before further persistent changes. A non-owner role without RLS bypass needs scoped grants and a backend-only policy. Preserve client denial while repairing access. Keep the new tables if they acquire data.

Review the full application patch and account provisioning process before permanent cutover. The default-false flag blocks existing mentors until individually verified. The SQL grants no approvals. Hosted application access, proxy handling, retention, signed playback and storage privacy still require separate verification.
