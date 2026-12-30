# SkillFlex Phase 01 security review

**Phase 01 remains PARTIAL. Hold merge and deployment.** **Production boundary.** The owner confirmed on 2026-12-29 that `skillflex-staging` serves the live site. Do not connect to it or run any checks, migrations, restores or reversals there. Only use a separate database independently verified to have no live traffic, credentials, jobs or integrations. See the [impact review](#production-connection-confirmed-on-2026-12-29).

## 1. Implementation and audit

| Control | Original behavior | Current behavior and evidence | Status |
| --- | --- | --- | --- |
| Public registration | Shared role enum accepted admins and signup could create an admin membership | Strict student and mentor contracts. Existing college slug and explicit video consent required for students. Tests cover invalid fields, duplicate email, scoped admin and student login. | Passed locally |
| Mentor approval | A new mentor could enter discovery and start reviewing immediately | Default-false approval. HTTP 202, no token. Login, current account, directory, allocation, switching, roster and review enforce approval. Tested approval and revocation with issued tokens. | Passed locally. Existing accounts need review |
| JWT and self-service | Protected routes trusted embedded role and profile IDs | HS256 verification and database recheck of active status, current role and profile. Strict profile updates. Tested token tampering, disabled accounts, stale roles and attempted self-approval. | Passed locally |
| Recording authorization | Any authenticated caller could poll any asset. A former reviewer could get a new link from feedback. | Owner or current verified mentor assigned to the owner of submitted work. No administrator override. Tests cover two colleges, unsubmitted uploads, missing IDs, reassignments, expired retention, former-author text and current-mentor playback. | Passed locally |
| Storage | Public local files, long-lived grants and stored URL fallback | Restricted local streams with byte ranges. Server-selected row and provider keys. Strict upload purpose, exclusive local writes, owner completion and remote existence checks. No fallback to historical URLs. Browser playback and local authorization passed. | Remote testing blocked |
| Webhook and replay | Anonymous events could change status, metadata or playback | Removed the mutation route. Malformed payloads, unknown IDs and repeated fake events leave the row unchanged. Browser clients use authenticated completion. | Passed for disabled integration |
| Auth throttling | Only AI Support had a separate message budget | Shared PostgreSQL counters cover global, IP and normalized login account windows. Tests cover concurrency, cooldown, shared IP, forwarded headers, generic login failures, second app instance and existing Support limit. | Passed locally. Edge verification pending |

The browser clears query data on logout, invalid sessions and new sign-ins. Cached links could otherwise cross accounts on a shared computer. Published lessons and lectures retain their own visibility paths. Lecture history now rechecks current membership. Client-selected switches cannot claim the server-only initial assignment exemption. Seven-day timing and human review rules stay intact.

### Configuration decisions and risks

- **Accounts.** A trusted operator provisions administrators and matching college memberships. No public admin creation or self-approval route exists. Review every existing administrator against authorized records. Earlier public signup means an existing privileged row alone cannot establish legitimacy. Review seeded accounts and revoke or rotate any exposed demo credentials. Approve individual mentors only after identity checks. Document who approved them outside the app. There is no approval dashboard or approval audit trail in this change.
- **Enrollment.** An existing slug is still the institution check. It does not verify enrollment with a college. Login errors are uniform for unknown addresses and invalid passwords. Duplicate signup still returns a generic 409. Successful student signup immediately issues a token, so signup outcomes can distinguish an existing address. Eliminating that distinction fully requires a different enrollment flow.
- **Access after switching.** Current assignments allow review of submitted work including reviewed history, in line with the existing submission model. Former reviewers can read their own feedback text. Confirm that interpretation with the product owner. Signed URLs are bearer grants. Switching or deactivation stops new grants, while issued student links can remain valid for up to five minutes. Published learning media use up to one hour. A seek after expiry may require reloading. Older grants issued before rollout retain their original validity.
- **Uploads.** R2 PUT grants last one hour and can be reused for the same reserved key until expiry. Supabase controls upload ticket expiry. Files are not inspected for content or malware. Local playback supports WebM and MP4. Validate legacy media paths and provider transitions before rollout. Mismatched rows fail closed. Check lifecycle rules for abandoned or interrupted uploads.
- **Webhook.** The reviewed local, R2 and Supabase clients do not rely on provider callbacks. No live provider signature contract was available. Signed event success, timestamp validation and retry processing are inapplicable while disabled. Before adding a provider callback, verify its documented authentication and raw body requirements, bind event and object identity, and test deduplication and allowed transitions.
- **Limits.** Proposed defaults are five failed or outstanding logins per account and 100 login requests per IP per 900 seconds, 30 signup attempts per IP per 3,600 seconds and 600 combined requests per minute. The signup budget is higher than the suggested five to accommodate shared campus IPs. Test against onboarding traffic. Each successful login releases one account reservation. Blocked calls return 429 and Retry-After without extending expiry. The shared database stores HMAC keys and opportunistically removes expired counters. Load-test the global row and retain edge traffic protection. No Redis dependency was added.

## 2. Local verification on 2026-12-25

The integration pass started from 30 modified and 10 untracked files on main at 26a7135. It included all five project memory files and the complete tracked and new-file diffs. No root .env or deployment credentials were supplied. Tests used generated local secrets and synthetic fixtures on a disposable PostgreSQL 19 server listening only on a private Unix socket. No seed, reset, real account change, remote migration or deployment was performed.

| Check | Observed result |
| --- | --- |
| Install and audit | Node 24.22.3 and npm 11.19.1. A clean npm ci installed 290 packages. Both npm audit and npm audit --omit=dev returned zero findings. |
| npm run test:security | **24 passed, 0 failed, 0 skipped**. Five timing, three PostgreSQL attendance and sixteen security or edge tests. Prior run passed 20. Preserved four-minute attendance and seven-day switching. |
| Access regression | One verified mentor was assigned students from two institutions and could review both submissions. Unrelated accounts and administrators were denied. Reassignment stopped new grants to the former mentor and preserved their feedback text. Revocation blocked an existing token. |
| Media and edge regression | Checked 300-second grant ceiling, retention clamping, a valid shorter signed URL before and after actual expiry, ranges, tampering, wrong provider/path rejection, local file removal with row preservation, unauthorized cron, disabled webhook, malformed headers, oversized Worker input and configuration rejection. |
| Two independent local Node processes | Two Fastify listeners with separate pools shared PostgreSQL and one temporary signing secret. Alternating loopback calls with changing forwarded headers triggered 429 on account attempt 6, login/IP 101, registration/IP 31 and combined request 601. Retry-After values were 900, 899, 3600 and 49 seconds. Production default thresholds were used in test mode. No hosted traffic or capacity test. |
| Legacy schema and recovery | Separate migration test passed 1/1. An additional transaction with temporary NOLOGIN roles named anon and authenticated verified removal of SELECT, INSERT, UPDATE, DELETE and TRUNCATE after simulated broad grants. Changes rolled back. |
| TypeScript and production build | npm run typecheck and NODE_ENV=production npm run build passed across the workspaces, including Prisma generation, Vercel API bundling and Vite. Nonblocking Rollup comments in Zod and a 736 kB minified main JS chunk remain. |
| Chromium using Playwright | Production frontend against local Fastify and PostgreSQL. Verified production demo UI hidden, pending notice without a token, synthetic approved login, student registration, lesson listing, simulated camera and microphone recording, upload, submission, advancing mentor playback, rubric feedback, student feedback, human-derived plan and logout. Student width 390 px, mentor width 1280 px. |
| Cloudflare and Vercel | npm run cloudflare-build and Wrangler deploy --dry-run bundled assets, API and Prisma WASM locally. A separate local workerd probe caught a missing file URL at module startup. After the guard, the Worker and Vercel wrapper both returned generic BOOT_FAILED 500s with configuration absent. A Node adapter-pg query reached the isolated database. No successful hosted boot or Worker-to-database connection has been verified. |
| Git hygiene | git diff --check passed. Checked untracked content separately. No new credentials, generated bundles, database files or recordings found in the proposed changes. Existing public demo logins remain for disposable development only. The credential scan matched a deliberate rejected-secret prefix with a random test suffix. The combined 50-file patch applied cleanly to temporary copies of the base files and reproduced every changed file byte for byte. The real index remained empty. |

Browser, independent-process and adapter probes used temporary local harnesses. The repository includes the regression suite and a separate legacy migration test. Earlier attendance failures came from a missing open-lesson partial index, a fixed historical lecture date and a race where a connected-only sample could win. The corrected test checks the winning sample. No attendance algorithm changed.

### Dependency decisions

The initial production audit went from 24 package findings to 10 after removing public static serving and updating @fastify/jwt to 10.2.10. This pass reproduced the remaining eight high and two moderate entries. Counts include dependent packages affected by the same advisory. No forced audit fix or Prisma downgrade was used.

| Finding | Dependency and exposure | Resolution |
| --- | --- | --- |
| fastify · high | Direct API HTTP boundary. Validation, request handling and routing matter even with manual Zod validation. No application HTTP/2 listener. | 5.12.1 → 5.12.10, compatible routing dependencies refreshed |
| fast-uri · high | Transitive through Ajv and Fastify schema tooling. URI parsing and normalization affect schema processing. The app does not use this package for outbound host authorization. | 3.1.6 → 3.1.9 and 4.1.3 → 4.2.4 |
| semver · moderate | Transitive version-range parsing for plugins and tools. No user-supplied ranges identified. | 7.8.5 → 7.8.6 |
| zod · high | Direct API and shared schema dependency. Untrusted arrays can consume memory during validation. | 3.25.76 → 4.6.7. Removed reliance on private schema internals. |
| react-router · high | Transitive client redirects and path matching. SSR hydration advisory has limited applicability to this SPA. | 6.30.6 → 7.18.8 |
| react-router-dom · moderate | Direct navigation library inherits router risk. | 6.30.6 → 7.18.8. Existing React 18 declarative routes exercised in Chromium. |
| prisma · high | Direct development CLI, included in production audit via client peer dependency. Affected configuration path runs during tooling. | Kept CLI and client 6.19.3 |
| @prisma/config · high | Transitive CLI configuration loader. No request-controlled Prisma configuration found. | Kept 6.19.3 with two narrowly scoped overrides |
| deepmerge-ts · high | Transitive recursive configuration merge can exhaust the stack. | 7.1.5 → 8.0.3 |
| effect · high | Transitive template schema regex denial of service in the CLI dependency tree. | 3.21.0 → 3.22.6 |

The registry offered no patched release on the prior Zod, router or deepmerge-ts major lines. Revisit both overrides when Prisma updates its pins. Generation, schema setup, queries, tests and builds passed. Prisma 6.19.3 with adapter-pg 7.10.0 still requires a Worker staging check.

The full audit also exposed nine development entries (four critical, four high, one moderate). Updated Vite 6.4.6, concurrently 9.2.5 and Wrangler 4.177.0 within their major ranges. The lock now includes patched cross-spawn, shell-quote, source-map-js, Miniflare, undici and ws. These affect development servers, Windows shell invocation, source-map processing and emulated network traffic. Keep those tools private and use Node 24 or Node 22.19+ for Wrangler. The install allowlist follows the pinned workerd binary. Audits report known advisories at check time only.

### Repeat on a fresh disposable local database

Run from the repository root with TEST_DATABASE_URL set to a fresh loopback PostgreSQL database reserved for testing. Never point these commands at shared or production data. The test suite creates and removes its own fixtures. The partial unique indexes are important even on a new database.

```bash
set -e
export NODE_ENV=test
export DATABASE_URL="${TEST_DATABASE_URL:?Set a disposable local PostgreSQL test URL}"
export JWT_SECRET="$(openssl rand -hex 32)"
export MEDIA_PROVIDER=local
export ACTIVITY_TRACKING_ENABLED=false
npm ci
npm run db:generate
schema=packages/db/prisma/schema.prisma
npx prisma db push --schema "$schema" --skip-generate
for file in add-mentor-verification add-auth-limits postgres-hardening add-learning-activity; do
  npx prisma db execute --schema "$schema" --file "packages/db/prisma/$file.sql"
done
npm run test:security
NODE_ENV=production npm run build
NODE_ENV=production npm run cloudflare-build
npx wrangler deploy --dry-run --outdir "$(mktemp -d)"
git diff --check
npm audit
npm audit --omit=dev
```

### Review branch recheck on 2026-12-28

On isolated local PostgreSQL, 24 of 24 application tests and the separate legacy migration test passed without skips. The cross-college review and switch test passed. All workspaces passed TypeScript checks. The review also checked the file inventory, patch reproduction against the base, whitespace, ignored artifacts and credential patterns. The earlier build, audit and browser results above are from December 25.

## 3. Migrations and recovery

The two hand-applied Prisma companion scripts are additive. `add-mentor-verification.sql` adds a non-null Boolean defaulting to false. Existing profiles lose mentor access until individually verified. Reapplication preserves explicit approvals. `add-auth-limits.sql` creates the counter table, primary key and expiry index, enables RLS and removes public and Supabase client grants. Both scripts reject incompatible column definitions. They cannot establish that existing approvals, policies or similarly named objects are trustworthy.

The isolated replay covered four user roles, memberships, a mentor closed to intake, an active assignment, learning content, a recording, a reviewed submission and feedback. Snapshot comparisons preserved legacy values and relationships. Incompatible flags and table definitions produced controlled failures. Rollback restored the old schema. A subsequent application and repeat retained an explicit synthetic approval and an existing counter. A non-owner read under pg_read_all_data saw no counter rows.

### Repeat the legacy test

Use a second, empty local database named `phase_migrations` on a disposable instance. The test role must be able to set the pg_read_all_data role. Confirm the target before preparing the old schema. The test checks for an empty legacy user table and rolls back its fixtures and DDL.

```bash
set -e
export NODE_ENV=test
export DATABASE_URL="${MIGRATION_TEST_DATABASE_URL:?Set the isolated phase_migrations URL}"
baseline="$(mktemp -d)"
git show 26a7135:packages/db/prisma/schema.prisma > "$baseline/schema.prisma"
npx prisma db push --schema "$baseline/schema.prisma" --skip-generate
node --test tests/migrations.test.mjs
```

### Step 1 rehearsal on 2026-12-25 — local pass, hosted check pending

A fresh PostgreSQL 19 cluster used a private Unix socket with TCP disabled. The first legacy test stopped at the socket-path guard. Moving the socket under the supported temporary directory allowed the unchanged test to pass 1/1. A separate rehearsal used a frozen local copy of the 26a7135 schema with the existing hardening and activity SQL plus 17 synthetic rows across the 31 legacy tables. No hosted database, real identity, recording or production connection was used.

- A non-superuser role owned mentor_profiles and could create objects in public. With a competing read lock the three-second timeout raised 55P03. An incompatible auth_limits table then triggered a separate failure in the second script. Each transaction rolled back both schema changes and preserved the original records.
- On retry both scripts committed together. A new connection confirmed the false approval default, counter expiry index, RLS and unchanged legacy values. Reapplication preserved an existing synthetic counter. Both simulated client roles lacked SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES and TRIGGER privileges. A fresh recovery clone of the frozen source matched the pre-change rows and had neither new schema object. This exercise does not verify managed backups or point-in-time recovery.
- **Separate API role** — A non-owner role with no RLS bypass received 42501 before and after granting table permissions alone. With a temporary backend-only RLS policy and SELECT, INSERT, UPDATE and DELETE, counter upsert and cleanup succeeded. The actual Prisma limiter recorded global and IP counters, released an account reservation and returned 429 with Retry-After 900 on the sixth outstanding attempt. The temporary policy was confined to the disposable database. No deployment policy was added. The cluster was stopped.

### Step 2 — Supabase read-only inspection, 2026-12-25

**Decision — hold both migrations.** Supabase confirmed the user-designated project `skillflex-staging` in ap-south-1 was ACTIVE_HEALTHY. The project reference matched the supplied target. Only project metadata, PostgreSQL catalogs, privileges and security advisor results were read. No application records or tokens were read in this step. This project was later confirmed to serve the live site. No hosted changes were made.

| Check | Observed on staging |
| --- | --- |
| Database | postgres, PostgreSQL 17.6. The inspection role reported USAGE and CREATE on public and could act as the mentor_profiles owner. The deployed API role is unverified. |
| Baseline at 26a7135 | 29 public tables, zero public views, all seven core tables. Missing battle_attempts and support_messages out of 31 expected tables. No additional public tables. This comparison checks names only. |
| Migration targets | mentor_profiles is a regular table with isAcceptingStudents and no isVerified. No auth_limits relation, conflicting type or expiry index name. No user triggers on the existing target. |
| Indexes | Valid partial unique indexes one_active_mentor and learning_activity_sessions_open_lesson_key. The media_assets_retention_sweep index was valid. |
| Row-level security | Enabled on 5 of 29 tables. No public policies. The five tables are live_class_registrations, live_classes, live_sessions, mentor_availability and pronunciation_attempts. Supabase reported RLS disabled in public and RLS enabled without policies. Default denial can be appropriate for backend-only tables. |
| Client database privileges | anon and authenticated each have schema usage and read and write grants on all 24 tables without RLS. Both have TRUNCATE on all 29 tables. RLS does not govern TRUNCATE. No direct API request, write or destructive test was attempted. |

Both roles can UPDATE users, org_memberships, student_profiles, mentor_profiles, mentor_assignments, submissions, feedback, media_assets and consent_records at the database permission level. The existing table-wide UPDATE on mentor_profiles would also cover a new isVerified column. If these tables are exposed to clients, this could bypass Fastify identity and approval checks. The inspection does not establish which operations the external Data API exposes or whether any data was accessed.

### Step 3 — Changes on the project later confirmed live, 2026-12-28

The [staging record and SQL](../packages/db/prisma/staging/phase-01/README.md) document the two changes that persist. The first restricted grants, including TRUNCATE and future table defaults for postgres. The second restored battle_attempts and support_messages with their keys and indexes. All 31 public tables have RLS. Neither anon nor authenticated retains table or column grants. The 31 informational no-policy findings match intentional client denial. The earlier inspection above describes the previous state.

A synthetic backend read and write check as postgres passed, both client roles were denied reads and the transaction rolled back. The two additive application scripts ran twice with all three mentors defaulting to unverified and a test counter preserved on reapplication. Rollback removed both schema additions and the expiry index. Separate checks found the original counts unchanged on each of the 29 tables, totaling 315 rows, and both restored tables empty. These checks did not compare individual hosted row contents. No real account was approved or modified.

### Production connection confirmed on 2026-12-29

The owner confirmed that this project serves the live website. The project name and earlier description did not establish isolation. Steps 2 and 3 cannot count as isolated hosted testing. The original bundle at 7402caa predates this correction.

- On December 28 at about 07:30 UTC, migration 20261228073004 revoked public table grants from PUBLIC, anon and authenticated, restricted future table defaults for postgres in public and enabled RLS across the original 29 tables. At about 07:41 UTC, migration 20261228074152 created battle_attempts and support_messages with restrictive access. These changes persisted. The synthetic writes and both application migrations rolled back.
- Before this confirmation, the December 29 read-only check found 31 tables with RLS, zero public table policies, no client table or column grants, 89 valid indexes, 50 foreign keys, no unvalidated table constraints and neither pending application change. The total was 329 rows. Counts alone cannot establish data integrity or the source of the increase. The inspection role was postgres. The Free plan was confirmed. An external backup and a successful isolated restore are unverified.
- Clients relying on direct database grants or an API role subject to RLS could encounter permission errors or empty results. The source at 26a7135 uses Prisma. The deployed role and other consumers are unknown. There is no verified outage or evidence here of unauthorized access. Ask the operator to review existing errors since December 28, including SQLSTATE 42501, sign-in and save failures. Do not restore broad grants or drop the new tables. Escalate any live issue to the owner for a separate production decision.
- No further queries or changes on this project. Select an independent target with synthetic fixtures, separate credentials and no production routes or jobs. Rehearse recovery there before permanent changes. Never transfer live accounts, secrets or media into the test environment.

### Step 5 — Separate Supabase rehearsal on 2026-12-29

**Limited pass.** The owner selected `kachra` for testing. Supabase resumed this separate Free project in Mumbai. It was active on PostgreSQL 17.11 when last checked. Resuming a paused project is not proof of backup recovery. No contact with the live project was made during this step.

- The project already contained four unrelated public tables with RLS and eight policies. No Edge Functions, Auth accounts, buckets, cron extension, foreign servers, subscriptions, custom public DDL triggers or other application sessions were observed. No edge or function events appeared in the available 24-hour window, which included paused time. These observations cannot rule out external clients or previously issued credentials.
- The test used only synthetic SkillFlex records. Prisma generated the 31-table baseline from 26a7135. The inputs included the partial indexes and the 17-row fixture from tests/migrations.test.mjs. The public-schema version passed locally on disposable PostgreSQL 19. The first local simulation of the separate schema stopped on the missing Supabase extensions namespace. Adding that empty namespace to the disposable simulation allowed the guard and all checks to pass.
- On the hosted project, a single transaction created a private schema, sf_rehearsal_p01. A guard checked the target layout, and the client roles lacked schema usage. Test copies of both migration scripts used this schema in place of public, including catalog checks. The repository migrations remain unchanged. This was a rollback rehearsal as postgres, not a deployment or an exact hosted test of the public-schema scripts.
- The initial default was false. A synthetic verification and a counter with two attempts survived reapplication. The expiry index was valid. All 32 test tables had RLS with no table or column privileges for anon or authenticated. Full legacy row comparisons across 31 tables passed after reapplication and again after savepoint recovery. The outer rollback removed the entire test schema.
- A separate postflight found the same four public table names with RLS and eight policies, no test schema and no public mentor_profiles or auth_limits. The test did not read or write rows in the unrelated tables. Their contents were not compared.
- Keep the existing public schema out of SkillFlex setup and testing. Before permanent changes, verify backup recovery and a dedicated application role in isolation. A real hosted backend, external Data API and private media tests are pending. Never direct a test service to the live project.

**Access for a later rehearsal on an empty, dedicated target only.** Confirm no production routes or jobs use the target. Use the authorized Supabase connection or a temporary TLS session via STAGING_DATABASE_URL. The role needs CONNECT, USAGE and CREATE on public, ownership rights over mentor_profiles and any existing auth_limits table, plus sufficient read access for the agreed preservation checks. A database owner may instead run the checks and provide redacted results. For separate API credentials, use a staging-only session or a scoped role switch to exercise effective access. No production secret, account write, dashboard administrator access or cluster superuser is needed. Run read-only preflight first. If the target identity, restoration point, owners, client grants or backend policy are unclear, stop before applying DDL.

### Staging change procedure, pending approval

1. Confirm a distinct staging project, database and backup with the database owner. Restore a sanitized snapshot in isolation, inventory counts and current grants, and rehearse point-in-time recovery. Managed backup restoration, production data distribution and lock timing remain unverified.
2. Inspect any existing approval flag, counter table, expiry index, policy, grant or trigger before proceeding. Check for duplicate active assignments and open lessons against the existing partial indexes. Verify direct client writes cannot change users, memberships, mentor approval, assignments or media. Do not use setup, db push, seed or reset on shared data.
3. Quiesce signup, review traffic and scheduled jobs for cutover. Old nodes ignore mentor approval. Use a single transaction with the reviewed staging role and a short lock timeout. The column addition requires an exclusive table lock. Run from the repository root only after separate authorization.

```bash
psql -X --set=ON_ERROR_STOP=1 --single-transaction \
  --dbname="${STAGING_DATABASE_URL:?Confirm isolated staging target}" \
  -c "SET LOCAL lock_timeout = '3s'" \
  -f packages/db/prisma/add-mentor-verification.sql \
  -f packages/db/prisma/add-auth-limits.sql
```

4. On error, stop, verify rollback against the snapshot and inspect the conflict before retrying. After commit, compare counts and approvals, verify backend counter read/write and client denial, then reconcile accounts. Preserve the additive schema during recovery. Keep access restricted, repair forward or use a known secure compatible release. Never drop approvals or counters to recover service. For suspected data loss, restore into isolation first, compare changes since the backup and obtain approval before any cutover.

## 4. Privileged account review

An authorized reviewer should use a read-only connection after schema preparation. Keep results in restricted audit records. The query intentionally excludes names, addresses, hashes, tokens and recordings. It ran successfully against the isolated test schema.

```sql
BEGIN READ ONLY;
SELECT u.id, u.role, u."isActive", m."orgId", m.role AS membership_role,
       p.id AS mentor_id, p."isVerified", p."isAcceptingStudents"
FROM users u
LEFT JOIN org_memberships m ON m."userId" = u.id
LEFT JOIN mentor_profiles p ON p."userId" = u.id
WHERE u.role IN ('college_admin','platform_admin','mentor')
   OR m.role = 'college_admin' OR p.id IS NOT NULL
ORDER BY u.id, m."orgId";
ROLLBACK;
```

1. Match each administrator to an independent appointment or provisioning record and verify continued need with the responsible owner. Check platform privileges separately. College administrators need exactly one intended college admin membership for the current single-college resolver. Flag missing, extra or conflicting memberships and known seed identities. Existing rows and email domains alone confer no assurance.
2. Reconcile every mentor profile, including previously verified rows, against independently verified identity and authorization. Intake preference is independent of approval. Review active students affected by withheld approval and students without an assignment. Legitimate cross-college assignments are expected.
3. Record ID, evidence reference, reviewer, decision, date and exceptions. Keep unresolved privileged access behind the rollout hold. Obtain explicit approval for each remediation or provisioning operation, including any session or demo credential rotation. No bulk approval. No account writes are authorized by this review.
4. After authorized remediation, repeat the read-only review and verify access boundaries with synthetic accounts, including stale tokens, scoped reports and removed approvals. Real account reconciliation is outstanding.

## 5. Hosted verification gates

Step 5 verified a separate hosted schema in a rolled-back transaction. A persistent staging environment has not been verified. Steps 2 and 3 involved the database now identified as live. The application connection, private bucket, actual ingress and account inventory remain unverified. The repository defaults do not establish deployed settings. Keep secrets in backend platform bindings and out of Vite, logs and Git.

| Setting | Required state |
| --- | --- |
| Both hosts | NODE_ENV=production, isolated TLS PostgreSQL DATABASE_URL with session-compatible pooling, independent random JWT_SECRET of at least 32 characters shared by API instances, explicit comma-separated exact HTTPS CORS_ORIGIN values without trailing slashes and private MEDIA_PROVIDER. JWT_EXPIRES_IN defaults to 7d. |
| R2 | MEDIA_PROVIDER=r2, R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and an explicit staging R2_BUCKET. Limit access to that bucket. Remove R2_PUBLIC_BASE_URL and disable public domains and r2.dev. |
| Supabase alternative | MEDIA_PROVIDER=supabase, HTTPS SUPABASE_URL, server-only SUPABASE_SERVICE_ROLE_KEY and explicit private SUPABASE_STORAGE_BUCKET. Check object policies and exposed schemas. |
| Scheduled retention | Vercel HTTP cron requires a separate random CRON_SECRET (minimum 16 characters). Cloudflare's scheduled event needs no HTTP secret. Leave the HTTP route closed on Workers unless separately needed. |
| Optional tuning | AUTH_LOGIN_FAILURES, AUTH_LOGIN_PER_IP, AUTH_REGISTER_PER_IP, AUTH_LOGIN_WINDOW_SECONDS, AUTH_REGISTER_WINDOW_SECONDS and AUTH_GLOBAL_PER_MINUTE have tested defaults in .env.example. No Redis, webhook or external AI credential required for this flow. Test URLs are local only. |

- **Ingress.** Wrangler selects the Worker, static SPA assets, nodejs_compat, production mode and R2. Its default name and bucket do not identify an isolated staging target. Vercel rewrites API requests to api/server.mjs via __path with a 30-second limit. Check /api/health, deep API routes, SPA fallback, CORS and OPTIONS on the selected host. Confirm Cloudflare overwrites [CF-Connecting-IP](https://developers.cloudflare.com/fundamentals/reference/http-headers/) and Vercel overwrites [x-vercel-forwarded-for](https://vercel.com/docs/headers/request-headers). Disable direct origin access, check any additional CDN and repeat with distinct clients. Direct Fastify ignores forwarding headers. Worker subrequests marked cf-worker or malformed client headers share a fallback address. Vercel requires VERCEL=1 and one valid IP, otherwise it uses the socket.
- **Limits.** Verify one shared database and signing secret across warm and cold instances. Test shared campus traffic, concurrent requests, expiry and Retry-After across actual instances. Measure contention on the global row. Enforce upstream body and traffic limits. The Worker also stops buffering after 1 MiB. Confirm signing query strings and authorization headers are redacted across proxies and logs.
- **Private media.** Using synthetic clips, deny anonymous listing and unsigned reads, test direct browser upload with exact origin CORS, authenticated completion, missing object rejection, ranged playback, expiration and retention deletion. Verify provider-side expiry after switching and private cache behavior. Supabase checks bucket visibility before signing. R2 privacy requires external inspection. Check old public paths, previously issued grants, stale uploads, provider mismatches and deletion backlog. The sweep processes at most 200 due rows per invocation. Investigate repeated errors before they delay later purges.
- **Scheduling and callbacks.** Both configuration files schedule retention at 03:00 UTC. Verify one intended scheduler, unauthorized HTTP denial, duplicate-safe cleanup and byte removal with feedback preserved. Confirm no upstream service needs a callback. POST /api/media/webhook must remain unavailable and repeated requests must leave records unchanged.
- **Acceptance.** Repeat the two-college student and mentor flow, switching, reports, live lecture and attendance on staging. Review physical-device recording and WebRTC separately. Record evidence, residual risk decisions and reviewer sign-off before reconsidering the hold.

## 6. Git integration proposal

The review retained the Phase 01 controls, supporting tests and documentation. The attendance edits are fixture and race corrections only. Removed obsolete public media proxying and the permissive environment fallback. Closed sensitive error reporting, deferred Worker database startup until bindings load, restricted local file handling, and added migration compatibility checks. No product feature, attendance rule or scoring changes. The dependency changes include the minimum required major lines for the identified advisories.

The review branch phase-01-staging-security starts at 26a7135. Review the changes in three commits.

1. Keep dependencies, contracts, API and frontend controls, additive migrations, environment changes and their regression tests together.
2. Review the staging SQL, rollback evidence, branch-specific Vercel setting, documentation and handoff together.
3. Review the corrected production boundary and the isolated Supabase rehearsal results before any further testing.

### Proposed pull request

**Title** — Harden SkillFlex account access, private recordings and shared login limits for Phase 01

**Summary** — Restrict public enrollment, require mentor verification, check live roles and assignments, disable unsigned callbacks, limit signed playback and share abuse counters across instances. Preserve human feedback and authorized cross-institution review. Patch dependency findings and document the two additive SQL changes.

**Evidence** — 24 application tests and one migration test passed. Clean install, full and production audits, TypeScript, production build, Chromium learning flow, Cloudflare build and Worker dry run passed locally. See sections 2–5 for limits and recovery.

**Rollout** — Hold merge and deployment pending explicit approval, database and account review, private storage, trusted ingress and hosted acceptance evidence. The review branch disables Vercel Git deployments by branch name. Confirm platform behavior independently. GitHub Pages publishes on main pushes.

## File inventory

All paths are repository-relative. The review branch changes 39 existing files and adds 18 files.

| Area | Modified files | New files |
| --- | --- | --- |
| Runtime, configuration and dependencies | `.gitignore`, `api/server.mjs`, `apps/api/src/vercel.ts`, `apps/web/package.json`, `apps/web/vite.config.ts`, `packages/shared/package.json`, `.env.example`, `scripts/ensure-env.mjs`, `package.json`, `package-lock.json`, `apps/api/package.json`, `apps/api/src/app.ts`, `apps/api/src/cloudflare.ts`, `apps/api/src/lib/env.ts` | — |
| Accounts, registration, approval and throttling | `packages/shared/src/contracts/index.ts`, `apps/api/src/lib/auth.ts`, `apps/api/src/modules/auth/routes.ts`, `apps/api/src/modules/mentorship/routes.ts`, `apps/api/src/modules/mentorship/service.ts` | `apps/api/src/modules/auth/limits.ts` |
| Database, verification and trusted fixtures | `packages/db/src/index.ts`, `packages/db/prisma/schema.prisma`, `packages/db/prisma/seed.ts` | `packages/db/prisma/add-mentor-verification.sql`, `packages/db/prisma/add-auth-limits.sql` |
| Media ownership, storage and disabled webhook | `apps/api/src/jobs/retention.ts`, `apps/api/src/lib/media.ts`, `apps/api/src/modules/media/routes.ts` | `apps/api/src/modules/media/access.ts` |
| Playback and lecture visibility | `apps/api/src/modules/submissions/routes.ts`, `apps/api/src/modules/feedback/routes.ts`, `apps/api/src/modules/curriculum/routes.ts`, `apps/api/src/modules/live/routes.ts`, `apps/api/src/modules/live/service.ts` | — |
| Signup UI and session cache | `apps/web/src/features/auth/AuthPage.tsx`, `apps/web/src/lib/auth.tsx` | — |
| Regression coverage | `apps/api/src/modules/activity/integration.test.ts` | `tests/security.test.mjs`, `tests/edge.test.mjs`, `tests/migrations.test.mjs` |
| Setup, evidence and handoff | `CHANGELOG.md`, `README.md`, `docs/data-model.md`, `docs/dpdp-compliance.md`, `docs/cloudflare-migration.md` | `AGENTS.md`, `PROJECT_CONTEXT.md`, `PROJECT_STATUS.md`, `HANDOFF.md`, `docs/phase-01-security.md` |
| Staging checks and deployment guard | `vercel.json` | `packages/db/prisma/staging/phase-01/20261228073004_restrict_client_table_privileges.sql`, `packages/db/prisma/staging/phase-01/20261228074152_restore_baseline_tables.sql`, `packages/db/prisma/staging/phase-01/README.md`, `packages/db/prisma/staging/phase-01/check-backend.sql`, `packages/db/prisma/staging/phase-01/preflight.sql`, `packages/db/prisma/staging/phase-01/rehearse.psql` |
