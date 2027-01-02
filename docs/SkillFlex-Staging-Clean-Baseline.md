# SkillFlex staging database baseline

**Observed 2026-12-31 UTC from Supabase project `sjfhiemzegdrvgnpxefk`.** Current display name `kachra`. Proposed display name `skillflex-p01-staging`. Status ACTIVE_HEALTHY, Mumbai `ap-south-1`, Free, PostgreSQL 17.11. The target reference is the identity check. The similarly named production project has reference `gpasfonvmtwokmnnuyki` and is excluded.

## Before and after inventory

| Inventory | Before retirement | After retirement |
|---|---|---|
| Public application tables | listings, 6 rows. orders, 10 rows. profiles and order_events, zero rows each. | 0 public relations. All four tables absent. |
| Public application columns, constraints and indexes | 43 columns, 12 constraints including 3 foreign keys, 5 valid indexes. | Retired with the owning tables. |
| Policies and grants on the four relations | RLS enabled on all four, 8 policies, broad relation ACLs. | 0 public table policies, 0 public tables or sequences to which obsolete grants apply. |
| Public application functions, sequences and non-internal triggers | 0 recorded. | No stand-alone items were removed. Public has 0 functions and sequences. |
| Publication | `supabase_realtime` included listings, orders and order_events. | Publication retained with 0 public members. |
| Managed schemas | auth, extensions, graphql, graphql_public, pgbouncer, realtime, storage and vault, plus public. | Same schemas retained. Supabase created its own migration ledger schema and one tracking table for this operation. |
| Managed data | 0 Auth users, identities and sessions, 0 buckets and objects, 0 Vault-secret rows. | Counts unchanged. |
| Protection and privileges | Roles, memberships, public schema ACL and public creator defaults existed. Six enabled provider DDL event triggers. | Role, membership, ACL and default-grant fingerprints unchanged. Six event triggers remain. Review the broad defaults before creating SkillFlex objects. |
| Extensions | pg_stat_statements, pgcrypto, plpgsql, supabase_vault, uuid-ossp. | Inventory and versions matched. |
| Database footprint | 12,441,267 bytes. | 12,064,435 bytes at postflight. Provider disk and organization quota usage were outside the connected SQL view. |
| Connectivity and tier | PostgreSQL was reachable through connector TLS. Organization on Free. | Connector TLS 1.3 and API HTTPS verified. The direct route was not reachable from this workspace. No pooled login was attempted. Organization remains on Free. |

## Secure connection and vault preparation

No migration or runtime database login was provisioned. Use Supabase Connect for the exact staging IPv6 direct and IPv4 session-pooler endpoints after confirming the reference. Direct and Supavisor **session** mode both use port 5432, with different hosts and pooler login formats. Use the actual provider-supplied CA/trust instructions and validate hostname and certificate in the chosen driver. Do not assume the pooler instance index, hostname, or project-specific username. Keep shell startup, deployment settings and logs free of secret values.

| Vault secret or process variable | Intended use |
|---|---|
| `STAGING_DATABASE_URL` | Approved read-only metadata preflight credential for the identified project. An operator-only input and separate from the application runtime value. |
| `STAGING_MIGRATION_URL` | Direct TLS PostgreSQL connection where IPv6 is available. Otherwise use the verified IPv4 session pooler. Intended for the dedicated migration operator and reviewed DDL. |
| `STAGING_RUNTIME_DATABASE_URL` | Distinct restricted application login. Provision only after the actual business ACL plan is reviewed. Use the verified session pooler and bound Prisma connections. At staging app start, supply this value to the application's existing `DATABASE_URL` using the hosting vault. |
| `STAGING_BACKUP_URL` | Dedicated backup operator with controlled read rights and complete visibility for the approved export. Prefer direct TLS. Protect and verify the role, RLS visibility and complete export before relying on it. |
| `STAGING_RESTORE_URL` | Independent disposable recovery database on a different isolated instance. Verify it separately and keep it entirely outside the staging application environment. |
| `PGSSLROOTCERT` or driver CA setting | Trusted CA path or store for verification, where the driver requires it. Use `sslmode=verify-full` for libpq clients. Validate Prisma's compatible strict verification settings on the actual version. |

Keep credentials outside Git and chats. Establish a secure handoff before rotating any project-scoped password, legacy API/JWT key, third-party token or previously issued login. Identify the old consumers and replacement paths first. Preserve Supabase-managed roles. Runtime must have no schema ownership, DDL, RLS bypass, privileged role membership, or direct auth-session or audit-table writes. Do not use owner credentials for runtime.

## Gates before SkillFlex initialization

1. Complete the approved display rename through authorized project settings and confirm the reference is unchanged. Verify billing/Usage, Data API exposed schemas and defaults, Auth settings and integrations from owner-authorized read-only management access. Keep project-wide roles and credentials outside the legacy cleanup scope unless attributable and approved.
2. Validate actual direct and Supavisor session TLS routes with the approved runtime/migration architecture. Approve a narrow hosted role design, including explicit prevention of unintended default table, column, sequence and function grants for the intended application creators. Keep ordinary client roles excluded and private schemas out of exposed schemas.
3. Preserve the old encrypted backup and independently review or take a clean baseline backup before any new migrations. Keep the current snapshot and restore artifacts available for owner-approved recovery.
4. Obtain explicit approval for Step 11.4. Install the reviewed SkillFlex baseline and Phase 01 migrations only in that step.

[Step 11.3 report](SkillFlex-Phase-01-Step-11-3.md) · [Step 11.2 recovery report](SkillFlex-Phase-01-Kachra-Backup-Report.md)
