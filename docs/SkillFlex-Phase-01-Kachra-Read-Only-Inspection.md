# SkillFlex Phase 01 · kachra read-only inspection

**2026-12-31 UTC · Preserve the existing project.** The owner canceled the proposed Neon plan and authorized a read-only inspection of `kachra`. The project is active on Supabase Free in Mumbai, with PostgreSQL 17.11. It contains 16 records in an existing application schema, tables enrolled in Realtime, broad default grants, and unclassified database connections. Existing consumers and an independent recovery path have not been confirmed. In-place repurposing for full Phase 01 staging is unsuitable on the current evidence.

The hosted investigation used `kachra` management inventory, PostgreSQL catalog queries and aggregate counts only. No record payloads, Auth identities, object keys, access tokens, or connection secrets were collected. No hosted writes, deployment, or purchases were performed. The live `skillflex-staging` project was excluded from all project-level queries and database access.

## Database and data presence

| Schema | Observed objects |
|---|---|
| `public` | Four existing tables, owned by `postgres`. No views or user-defined functions were found in this schema. |
| `auth`, `storage`, `realtime` | 27, 10 and 9 managed tables respectively, including partitions where present. |
| `extensions` | Two views. `pgcrypto` 1.3, `pg_stat_statements` and `uuid-ossp` are installed here. |
| `vault` | One managed table and one view. A count found zero stored secrets. |
| `graphql`, `graphql_public`, `pgbouncer` | Present as managed schemas. |
| SkillFlex private schemas | No `sf_auth` or `sf_audit` schema and no visible persistent rehearsal schema. |

| Existing public table | Exact row count |
|---|---:|
| `listings` | 6 |
| `orders` | 10 |
| `order_events` | 0 |
| `profiles` | 0 |

Three foreign keys link `orders` to `listings`, `order_events` to `orders`, and `profiles` to `auth.users`. Empty tables are part of that structure. The contents and ownership of the 16 records remain unclassified. Preserve tables, rows, foreign keys, indexes, grants, and Realtime configuration.

## Auth, Storage, Edge Functions and dependencies

| Area | Verified observation | Open evidence |
|---|---|---|
| Storage | Zero registered buckets and zero objects. No bucket policies appeared in the policy inventory. | Organization-wide billed usage and project filesystem usage were outside connected visibility. |
| Auth | Zero users, identities, sessions, refresh tokens, MFA factors, SSO providers, SAML providers and Auth audit entries in the queried tables. No user-defined Auth triggers were found. | Hosted settings for signups, providers, redirect URLs, SMTP, hooks, token/session policy and external auth clients require read-only settings evidence. An empty `auth.users` does not establish how these are configured. |
| Edge Functions, branches and migrations | Management inventory returned empty lists for deployed Edge Functions, branches and recorded migrations. Existing SQL schema proves the project has database objects beyond the managed baseline. | The migration list is limited to recorded migration history. Preserve actual DDL even when that list is empty. |
| Internal dependencies | `listings`, `orders` and `order_events` are in the `supabase_realtime` publication. No `cron.job`, foreign servers or logical replication slots were observed. Four other client sessions existed at the time of inspection. Their origin and purpose were not classified. | Realtime enrollment shows configuration rather than confirmed subscriber traffic. Owners must identify connected apps, service keys, integrations, traffic and scheduled jobs outside Postgres. |
| App traffic and repository references | The 24-hour aggregated log query returned 69 pooler and 12 PostgreSQL events, with no edge, Auth, or Function events returned. The SkillFlex source scan for the project reference and name located historical documentation and guidance. | Logs within one window cannot establish inactivity. Managed sessions and inspection traffic can contribute. No external repositories, deployment environment values, or consumers of leaked or previously issued keys were inspected. |

## Permissions and suitability

- RLS is enabled on all four public tables and is not forced. `anon`, `authenticated` and `service_role` have schema usage and broad effective table privileges on all four. The table grants include `TRUNCATE`, which row policies do not constrain. Service role and the database administrator have RLS bypass. No write or external API access was exercised.
- The three Realtime tables have unconditional public policies for SELECT and INSERT. `listings` and `orders` also allow UPDATE through unconditional policies. No policy was found for `profiles`, which denies row access for ordinary roles subject to RLS even with table grants.
- Catalogs show broad defaults on newly created public tables, sequences and functions for the managed creators. The external Data API exposure setting was not verified. Applying a shared-schema migration or changing global client grants could expose new tables or break existing clients. Preserve today's access settings pending a separate, owner-approved review. [Supabase Data API and RLS controls](https://supabase.com/docs/guides/api/securing-your-api)
- A private schema and restricted login could support a separately authorized, rollback-only SQL rehearsal. It cannot substitute for the exact current Fastify/Prisma staging path because the limiter explicitly addresses `public.auth_limits`. A search path change cannot redirect those queries. Prior rollback-only rehearsals used modified copies of the migration SQL and did not exercise full hosted behavior. Use a dedicated database boundary for any later persistent run. [Phase 01 runbook](phase-01-security.md)

## Capacity and recovery

- PostgreSQL reported **12,441,267 bytes** for the current database, roughly **11.9 MiB**, and `max_connections=60`. Object storage currently has zero objects. Supabase advertises a 500 MB Free database quota and 1 GB of file storage, with a separate fixed 2 GB disk per Free project. The database size excludes full disk/WAL usage and does not establish organization-wide quota headroom or the pooler's current capacity. Confirm organization Usage and project disk with owner-provided redacted dashboard evidence. [Database size](https://supabase.com/docs/guides/platform/database-size) · [Pricing and quotas](https://supabase.com/pricing)
- **Recovery readiness is unverified.** The existing synthetic Step 6 restore proved recovery of its own fixture, which did not cover `kachra` application rows or settings. The current connector has no backup inventory or project Auth settings tool. No redacted backup inventory, export manifest, independent restore location, or restore verification was available for the existing application. Supabase recommends periodic off-site logical exports on Free. Database exports do not include Storage object bytes, and Auth settings or custom managed-schema changes may require separate capture. [Supabase backups](https://supabase.com/docs/guides/platform/backups)
- **Next decision.** Preserve `kachra` as-is. Obtain the owner's app and integration inventory and redacted Auth, disk/usage and backup evidence. If the owner wants broader evaluation, request a separately approved encrypted export of the current schema, rows, ACLs, Realtime enrollment and authorized configuration, then verify an independent restore. Reassess eligibility only after dependency ownership and recovery are established. Any later migration or ACL change requires explicit approval. Full SkillFlex staging needs a dedicated database boundary and reviewed restricted credentials, not a schema overlay on the existing public tables.

The 53 previously passing local regression tests and Phase 01 implementation were preserved. No application or test code changed and no test rerun is claimed. **Phase 01 remains PARTIAL.**
