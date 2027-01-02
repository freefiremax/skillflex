# SkillFlex Phase 01 · Step 11.4 migration report

**Hosted initialization blocked before any write.** The source of truth is the repository at `b009b02` and the staging migration ledger read from the authorized reference.

## Baseline and order

The pre-Phase-01 Prisma schema is `packages/db/prisma/schema.prisma` at **`26a713578c12f9b8df8d2372624af7989b90f674`**. Prisma **6.19.3** generated the empty-to-baseline SQL offline. Its datamodel comparison against the current schema found only the default-false `mentor_profiles.isVerified` field, the `auth_limits` table, and its expiry index. The private schemas, triggers, RLS and partial indexes live outside the Prisma datamodel.

| Order | Reviewed repository source |
|---|---|
| 1 | Generate and review empty-to-baseline SQL from the exact Git object. Provision it in the empty application schema with the reviewed migration login. Confirm the Step 11.3 retirement ledger entry remains. |
| 2 | `packages/db/prisma/add-mentor-verification.sql`, then `add-auth-limits.sql`. Preserve the default-false verification flag and backend-only counter policy. |
| 3 | `packages/db/prisma/postgres-hardening.sql` and `add-learning-activity.sql` for partial indexes and activity constraints. The older live-class, battle-attempt, support-message and pronunciation-attempt tables are represented by the baseline Prisma schema. Review any additional older script-specific DDL against the generated SQL before selecting it. Historical mentor email conversion and the Step 11.3 retirement are outside clean SkillFlex initialization. |
| 4 | Review default privileges and enable RLS on application tables before any client access. Verify `pgcrypto` in `extensions`. Provision approved, separate NOLOGIN NOINHERIT owners and groups. Run `packages/db/prisma/add-auth-sessions.sql` in its required transaction. |
| 5 | Run `packages/db/prisma/add-security-audit.sql` in a separate reviewed transaction after session migration. Verify stable definer ownership, fixed search paths, restricted function execution and all eight audit triggers. |
| 6 | Apply a reviewed **hosted** role and policy design. The reviewed fixture `tests/restricted-business.sql` requires a private local cluster and trusts application-level scope for some rows. Keep it local. Confirm positive and negative workflow permissions before issuing runtime secrets to the test runner. |

The project uses Prisma datamodel SQL and standalone companion scripts. It has no Prisma `migrate deploy` directory to replay. Supabase listed exactly one historical entry, `20261231054043_retire_kachra_obsolete_application_tables`. No new hosted ledger entry, role, table, policy, fixtures, or audit events were created in this step. Use verified, reviewable SQL, preserve ledger history, record scripts and checksums, and avoid reset, force reset, developer seed, or replaying the retirement.

The sequence was used in the isolated local regression setup. The PG19 suite verified legacy rollback and reapplication, actual restricted local logins, operator-only decisions, audit rollback and session revocation. See the local PostgreSQL 17 recovery report for major-version rehearsal evidence. None of these results exercises a hosted migration account or the managed provider settings.

## Hosted execution gates

Verify the exact staging reference before each write. Use a transaction per reviewed SQL unit, explicit lock and statement timeouts, and a stop-on-error client. Before a commit, rollback on a failed check. After commit, preserve the ledger and audit history, isolate the target and select a reviewed forward repair or an independent restore. Finish the credential, Data API and pool preflight in the Step 11.4 report first.

[Step 11.4 report](SkillFlex-Phase-01-Step-11-4.md) · [Permission matrix](SkillFlex-Hosted-Database-Permission-Matrix.md) · [Recovery report](SkillFlex-Staging-Recovery-Report.md)
