# SkillFlex Phase 01 · Step 11.4 hosted database verification

**Hosted migration blocked before any write. Phase 01 remains PARTIAL.** The authorized project was verified by reference **`sjfhiemzegdrvgnpxefk`**. It still displays **kachra**, on Supabase Free in Mumbai, PostgreSQL **17.11**. Its API and direct database endpoints matched the pre-rename record. The production project **`gpasfonvmtwokmnnuyki`** was outside this verification.

## Read-only hosted results

| Check | Result |
|---|---|
| Step 11.3 baseline | Zero public relations and functions, application RLS policies, public Realtime members, Auth users, and Storage buckets. No private SkillFlex schema or planned role exists. The ledger contains the retirement entry only. Six pre-existing public default ACL catalog entries remain. |
| Connector and timeouts | Management SQL reached PostgreSQL 17.11 using TLS 1.3. The connector identity was `postgres` with RLS bypass. It reported max_connections=60, statement_timeout=2 minutes, and zero lock and idle-in-transaction timeouts. A read-only probe with a temporary 150 ms statement timeout canceled a 350 ms wait with SQLSTATE 57014. That is evidence for the connector session. |
| Direct PostgreSQL | The verified direct endpoint probe returned network unreachable before the TLS handshake from this environment. Driver certificate and hostname validation remain unverified on the direct route. |
| Supavisor, app and migration logins | Blocked. No staging-scoped endpoint credentials were present in the workspace. Actual role separation, pool contention/timeouts, session identity and pinned Prisma behavior through Supavisor are unverified. |
| Existing credential access and provider settings | The connector cannot inspect or rotate project credentials, reveal their external consumers, or verify Data API exposure and Auth provider settings. No scoped login was available. No hosted rotation, revocation, role provisioning or schema change was attempted. |
| Synthetic workflow, security and recovery | Blocked behind secure credentials and hosted initialization. No hosted seed rows, auth session or audit records were created. No initialized-hosted backup was possible. |

The direct probe and connector checks used the staging reference. There were zero hosted writes of any kind. The display rename is a management task and remains pending.

## Session pooler retry

On 2026-12-31 the management connector confirmed `sjfhiemzegdrvgnpxefk` still displayed **kachra** in Mumbai and reported a healthy PostgreSQL 17 project. The project API hostname matched the reference. The runner had no nonempty `STAGING_DATABASE_URL` and no matching binding in the available environment configuration. Setup-only availability could not be established. No alternative source of credentials was used.

The credential-free PostgreSQL TLS probe to `aws-0-ap-south-1.pooler.supabase.com` on TCP 5432 returned connection refused, including outside the sandbox. No certificate was received. The cause is undetermined. Certificate chain and hostname verification, authentication, and staging identity through the pooler are still unverified. No role, credential, schema or data changes were made. The local test counts below are from the earlier rehearsal.

1. Treat the disclosed staging password as compromised. Verify the project reference in the dashboard, identify consumers and replace only the affected staging credential under Database → Settings. Update its vault entries. Do not reuse it for ordinary runtime access.
2. Confirm the exact session host and project-qualified username using Connect → Session pooler. Use a runner with permitted outbound TCP 5432. Securely bind a staging-only `STAGING_DATABASE_URL` at task runtime. HTTPS-only secret substitution cannot supply native PostgreSQL authentication.
3. Check the exact endpoint, database and project suffix before login. Validate the server CA and hostname with full verification. Confirm the expected session identity and compare the staging retirement ledger with the management inspection in a read-only transaction. Stop on mismatch.
4. After that check, use separate provisioning access to prepare the [role matrix](SkillFlex-Hosted-Database-Permission-Matrix.md). Prove each login's positive and negative permissions before migrations.

## Local results

| Check | Actual result |
|---|---|
| `npm run test:security` | 30 passed |
| Restricted business boundary suite | 1 passed |
| Legacy migration suite | 1 passed |
| Authentication and audit suite | 21 passed |
| Total on isolated PostgreSQL 19 | **53 passed, 0 failed, 0 skipped, 0 canceled** on the final runs |
| TypeScript and production build | Four workspaces passed type checks. Production build passed. Vite emitted nonblocking annotation and bundle-size warnings. |
| Dependency audits | Full audit reported **3 high** findings in the development chain `wrangler → miniflare → ws`. Production-only audit reported **0**. The installed `ws` is 8.23.1 and the reported ranges include versions below 8.23.4. The audit reported no automatic fix. No package change was made. |
| PostgreSQL 17 compatibility and independent logical restore | Reviewed SQL ran locally on PostgreSQL 17.12. An independent local restore matched the synthetic data and effective schema. Session and audit rollback worked after restore. [Recovery report](SkillFlex-Staging-Recovery-Report.md) |

The initial security run completed 27 passes and canceled three activity cases because the test-only JWT secret was absent. With the test-only JWT secret set, an intermediate wrapper exited nonzero despite reporting 30 passing cases. A fresh private-cluster confirmation with the TAP reporter returned Node test exit 0 with all 30 cases passed. The final totals exclude both earlier attempts. Prior implementation, migrations, assignments policy and the two Phase 02 findings remain preserved. The cumulative patch SHA-256 was verified again.

## Exact owner handoff before hosted work can resume

1. In Supabase, verify **project reference `sjfhiemzegdrvgnpxefk`** in project settings. If completing the pending display rename, change only the name to **skillflex-p01-staging** and verify the reference and endpoints remain stable. Keep the separate production project out of the session.
2. Review **Project Settings → API Keys** and **Database → Settings** against old app integrations and secrets. Revoke individually attributable obsolete secret API keys after confirming consumers have been retired. If the old app knew the staging database password, reset **only this project's** database password after identifying its consumers and staging the replacement in a secure vault. Legacy JWT or signing-key changes have wider project effects. Inventory them under **Authentication → JWT Signing Keys** and coordinate replacements and authorization before any revocation. Review **Integrations → Data API** exposed schemas and auto-grants, and **Authentication → Providers / URL Configuration / Hooks** for retired settings. Share only redacted settings, key labels, and change confirmation. [Supabase API security](https://supabase.com/docs/guides/api/securing-your-api) · [Supabase key rotation](https://supabase.com/docs/guides/auth/signing-keys)
3. Use **Connect** to obtain the project-specific direct connection and **Session pooler**, with provider CA and TLS details. Validate from a permitted runner, including the pooler identity and an endpoint mismatch rejection. Provide short-lived provisioning access to a secure runner if the operator still needs to create login roles. Use it only for reviewed bootstrapping. Then supply separate `STAGING_DATABASE_URL` (read-only), `STAGING_MIGRATION_URL`, `STAGING_RUNTIME_DATABASE_URL`, `STAGING_BACKUP_URL`, and `STAGING_RESTORE_URL` credentials through the runner's secret store. Never paste their values into chat, source, or logs. Avoid a normal app process using the dashboard/connector owner identity. [Connection guide](https://supabase.com/docs/guides/database/connecting-to-postgres) · [Staging baseline](SkillFlex-Staging-Clean-Baseline.md)
4. Resume Step 11.4 on that verified target after the secure handoff. Follow the reviewed migration sequence and hosted matrix, then create synthetic fixtures, verify real allowed and denied workflows and complete independent recovery from the initialized hosted database. Capture sanitized evidence and confirm pre-change and post-change history. [Migration report](SkillFlex-Hosted-Migration-Report.md) · [Permission matrix](SkillFlex-Hosted-Database-Permission-Matrix.md)

## Step 11.5 prerequisites

Step 11.5 cannot start while the hosted portion of Step 11.4 is blocked. For the later application and provider smoke step, require a verified hosted migration ledger, restricted runtime and role separation, direct and session-pool TLS behavior, passing hosted RLS/Data API, session, audit and business cases, and an independently verified encrypted staging backup. Review the development audit findings before running vulnerable tooling against untrusted traffic. Confirm separate staging JWT and job credentials, protected staging frontend/backend access, the approved private media setup and retention plan. Request separate approval for any deployment and provider setup. Phase 01 remains PARTIAL pending that evidence.

[Sanitized evidence](SkillFlex-Phase-01-Step-11-4-evidence.json)
