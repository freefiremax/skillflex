# SkillFlex Phase 01 · Step 11.2 backup report

**PostgreSQL logical recovery passed for the existing kachra application. Full Supabase project recovery is unverified. Phase 01 remains PARTIAL.** The owner identified kachra as an unused project and selected it as the proposed dedicated staging environment. This step covered backup and independent recovery. Repurposing requires final approval.

## Source and dependencies

- The Supabase management inventory resolved `kachra` to **`sjfhiemzegdrvgnpxefk`**, Mumbai, PostgreSQL 17.11. Its verified API base URL was `https://sjfhiemzegdrvgnpxefk.supabase.co`.
- The separate inventory entry `skillflex-staging`, reference **`gpasfonvmtwokmnnuyki`**, serves production. No production SQL or project endpoint was contacted.
- Read-only catalog inspection observed four idle client sessions. Two used `supabase_admin`, one used `authenticator` consistent with Supabase Data API infrastructure, and one used `pgbouncer`. No client appeared under an unclassified role in this sample. Management/dashboard access can share a managed role, so the catalog cannot attribute every connection to a person or conclusively exclude an outside app. Background workers were separate. Earlier inspection found Realtime enrollment for listings, orders and order_events, no deployed Edge Functions, no branches, and no visible cron job relation, foreign servers or logical slots. No sessions were terminated and no credentials were revoked. Owner confirmation and the inventory support retirement planning. External configuration still needs confirmation before cutoff.
- The backup observed zero Auth users, identities and sessions, zero Storage buckets and objects, and zero Vault secret rows. Authentication settings, external clients, API/Data API settings and other control-plane configuration were outside the SQL export. The existing local repository referenced kachra in project documentation.

## Backup scope and integrity

A single SQL statement captured the source rows and catalog snapshot at **2026-12-31 05:02:32 UTC**. No password verifier or secret was queried. The authorized connection exposed SQL rather than a direct database connection for native `pg_dump`. The backup uses the source catalog and row snapshot plus PostgreSQL restore SQL. PostgreSQL encrypted the export to an ephemeral public transfer key before returning it. The final archive uses GnuPG AES-256 symmetric encryption with a random recovery key stored separately.

| Data or catalog item | Snapshot | PostgreSQL 17 recovery |
|---|---:|---|
| listings | 6 rows | 6 exact row values |
| orders | 10 rows | 10 exact row values |
| profiles | 0 rows | Empty table and schema preserved |
| order_events | 0 rows | Empty table and schema preserved |
| User-managed public structure | 4 tables, 43 columns, 12 constraints including 3 foreign keys, 5 valid indexes | Definitions, validations, indexes, ownership and table ACLs matched |
| Public RLS | 8 policies on 4 RLS-enabled tables | Exact policy and RLS flags matched. An isolated `anon` read returned 6 listings, 10 orders and 0 profiles, consistent with the observed policies. |
| App sequences, functions and non-internal triggers | 0 each in scope | Absence matched. Foreign-key enforcement is represented by restored constraints. Managed functions and triggers were not replayed. |
| Realtime | One publication with 3 public memberships | PostgreSQL publication flags and memberships matched. Supabase Realtime delivery was outside scope. |
| Source schema and default ACLs | 7 public schema ACL entries and 96 default ACL entries | Exact comparison including recorded grantors and grant options |
| Extensions | Inventory includes `pgcrypto` 1.3, `uuid-ossp` 1.1, `pg_stat_statements` 1.11, `plpgsql` 1.0 and Supabase Vault 0.3.1 | App-facing extension versions installed or present. Supabase Vault was catalogued as provider-managed. |

There were no count discrepancies. The archive records role attributes and memberships as metadata. The independent restore uses non-login stand-ins for the required managed grant principals, honors grant behavior including service-role RLS bypass where relevant, and creates an empty `auth.users(id)` compatibility table so the `profiles` foreign key can be verified. It does not recreate managed administrative memberships, Supabase Auth, Storage infrastructure, Vault, API keys, email/provider and webhook configuration, service logs, project settings, network restrictions, provider snapshots, or third-party environments. A regular logical export also cannot capture those control-plane settings or the bytes of any Storage objects. There were no registered Storage objects in this snapshot.

## Independent restore and artifact verification

Restored into PostgreSQL **17.12** in a temporary Docker container with network disabled, no published ports and a tmpfs data directory. The initial restore exposed an unqualified `uuid_generate_v4()` default and was rolled back locally. The recovery SQL now includes the source-compatible extension search path. The corrected restore passed exact comparison. A second, fresh verification database was restored from the **decrypted final archive**, and exact row, catalog and ACL comparisons passed again. The outer checksum and all six archive member checksums passed. The temporary container, plaintext working copies and ephemeral transfer keys were removed.

**Ciphertext SHA-256** `6c8360fc6f9534a5952449276885dda0e1dfe7a7564e7beedcf979b3aab122b8`. Size **10,655 bytes**. No Git commits or application changes were made. The 53 prior passes remain historical. The cumulative recovery patch still has SHA-256 `b474056616a24ee94b568e35ec4eb1b0158e8fcf59c117d61fa72f8bf156bdd1`.

Before any destructive approval, copy the encrypted backup and checksum to durable storage you control, store the recovery key separately in your password manager, and verify the checksum on the durable copy. Use only the isolated restore instructions. The two existing hosted projects were left unchanged.

[Recovery instructions](SkillFlex-Phase-01-Kachra-Recovery-Instructions.md) · [Recovery evidence](SkillFlex-Phase-01-Kachra-Recovery-Evidence.json) · [Proposed operations](SkillFlex-Phase-01-Kachra-Repurposing-Plan.md) · [Supabase backup documentation](https://supabase.com/docs/guides/platform/backups)
