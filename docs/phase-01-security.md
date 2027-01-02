# SkillFlex Phase 01 security review

## Phase 02.1 · 2026-12-31 · Local verification passed

P2-01 through P2-06 implemented locally. This supersedes the planning notes below. Phase 01 remains PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED. Only one optional resubmission after the first human evaluation is published. Keep immutable attempts, original completion credit, current verified mentor authorization and one equal eligibility unit per distinct evaluation. Never infer missing legacy recordings or a final score rule.

Apply add-submission-attempts.sql transactionally after Phase 01 on disposable local fixtures only. Read the [implementation report](phase-02-1.md) for files, migration, commands and evidence. PostgreSQL 17.12 passed 54/54 tests and separate independent migration recovery. Two Chromium workflows, type checks, build and both zero-finding audits passed. Codex Cloud only. Keep P2-07 through P2-17 and the hosted backlog open. Stop for owner review of legacy handling and score policy before further work.

## 2026-12-31 · Codex Cloud only

**Phase 01 PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED.** This supersedes earlier next steps. Supabase staging sjfhiemzegdrvgnpxefk remains reserved. No production access. Antigravity and GitHub Actions execution plans are canceled. Preserve both backup ZIPs. The [hosted release gate](hosted-verification-backlog.md) is mandatory before deployment or final readiness.

Miniflare now uses ws 8.23.4. All 53 local cases, type checks, production build and both audits passed. See [commands and evidence](local-security-review.md). Phase 02 is authorized. [Audit and checklist](phase-02-checklist.md) delivered before code changes. Next, test the one-resubmission limit and second human evaluation locally. Clarify timing before implementation. Preserve seven-day switching, cross-institution access, equal evaluation compensation, ₹4,000 per student per semester, multilingual lavender UI and the future AI architecture.

**Phase 01 remains PARTIAL. Hold merge and deployment.** **Production boundary.** The owner confirmed on 2026-12-29 that `skillflex-staging` serves the live site. Do not connect to it or run any checks, migrations, restores or reversals there. Only use a separate database independently verified to have no live traffic, credentials, jobs or integrations. See the [impact review](#production-connection-confirmed-on-2026-12-29).

Current [Step 8 authentication and migration requirements](#step-8--restricted-authentication-and-permanent-session-revocation) supersede the earlier login and session observations. Earlier sections retain their historical evidence.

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

### Step 6 — Logical recovery and restricted access on 2026-12-30

**Pass for synthetic recovery and scoped access. Phase 01 remains partial.** The only hosted target was kachra, a Free project running PostgreSQL 17.11. Two independent transactions used separate private schemas. No production calls or reads of unrelated application rows were needed.

| Check | Observed result |
| --- | --- |
| Export and cleanup | Exported 17 synthetic records and two login counters to a local JSON file. The source transaction rolled back. A new inspection confirmed the source schema and test role were absent before recovery. |
| Recovery from disk | Verified file checksums. Recreated the isolated schema from the versioned baseline, Phase 01 migrations with schema names adjusted, and test grant and policy definitions. Loaded the saved records without re-running the fixture inserts. All 19 rows matched exactly across 32 tables. The normalized schema and data digests matched the hosted source. |
| Structural checks | All 32 tables had RLS, 92 indexes were valid and 50 foreign keys validated. Both test policies matched. No client table or column grants were found. |
| Restricted SQL access | Used SET LOCAL ROLE for a non-owner, non-login role without superuser or RLS bypass. With grants alone it saw no rows and could not insert a counter. Two role-specific policies then permitted counter operations and reads of four mentor fields. The counter upsert, cap, release and cleanup passed. |
| Denials | The role could not change verification, read password hashes or mentor bios, or alter the counter table. Both anon and authenticated were denied counter reads, writes and mentor verification updates. |
| Cleanup | A fresh check after recovery matched the initial metadata, including four existing public tables with RLS and eight policies. Neither test schema nor the test role remained. Both hosted transactions rolled back. No persistent changes were made. |
| Application check | A separate PostgreSQL 19 cluster used a private local socket with TCP disabled. The same backup restored into a disposable database. A restricted login inheriting the test role ran the repository's Prisma code at bed9c83. Verified restored mentor and counter reads, endpoint and IP limits, a successful release, five concurrent reservations and a sixth rejection with status 429 and Retry-After 900. PostgreSQL denied approval changes and password-hash reads with SQLSTATE 42501. The local server was stopped. |

The local test caught a comparison error caused by using different schema baselines. It now compares schema digests within each environment and the data digest across environments. A deliberately altered local copy failed the digest check. A separate timing probe found that millisecond timestamp rounding can produce a retry value of 900 or 901 seconds for a fresh 900-second window. The test checks the exact stored expiry and its stability across retries. No application code changed.

**Limits and next action.** The JSON data and versioned schema definitions cover this fixture only. No provider snapshot, point-in-time restore, off-site recovery, media recovery, Supabase Auth restore or deployed Fastify login was verified. The connector provides SQL sessions and no managed backup restore workflow. The hosted test used a role switch. The actual application SQL targets public.auth_limits, so setting a private search path alone is insufficient. Keep kachra's existing public schema out of all SkillFlex tests. Use an empty, dedicated staging database for a real backend login and provider recovery test. Verify the backup method and restore destination before any permanent setup.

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

### Step 7 — Administrator and mentor account review on 2026-12-30

**Review performed. Rollout remains blocked.** Code at bed9c83 ran on a new PostgreSQL 19 cluster over a private socket. The API explicitly targets public.auth_limits, so the full application ran only against disposable local databases. No hosted environment, production account or shared staging table was accessed. The browser used the locally built web bundle and Fastify. The application tests used a fixture owner connection, separate from the restricted login tests.

- The 24 existing security and integration tests and the legacy migration test passed with zero skips. All four TypeScript workspaces and the production build passed. The build retained a 736.31 kB minified JavaScript chunk warning. Chromium 156 confirmed registration choices, pending state and client logout.
- Additional verification recorded 186 passing checks, four unmet session invalidation expectations and one blocked end-to-end login. These are individual checks across the application, browser, database and review queries. They are separate from the existing test totals.
- Platform administration and both colleges' scoped functions worked. Public promotion and profile changes to privileged fields failed. A newly pending and an existing unverified mentor shared the same false flag and could not sign in, review, get playback or become assigned. Mentor verification remains an operator action. There is no positive in-app administrator approval workflow or proof of exclusive operator authorization.
- The same verified mentor was assigned students in two colleges. Student B's switch removed the former mentor's access to new links while Student A's assignment remained intact. A short retention-limited link expired in real time. A separate five-minute grant was checked with an advanced clock. Former reviewers retained their feedback text. No cloud media provider was tested.
- Current account, role, membership and verification checks enforced restrictions while in force. A copied JWT still worked after browser logout. Unexpired JWTs also worked again after role restoration, account reactivation and mentor reapproval. Browser state removal cannot revoke a copied token. The default lifetime is seven days.
- The unchanged Step 6 grants supported counters and limited mentor reads and denied sensitive reads and privilege writes. Full login returned 503 when PostgreSQL denied users access. No permissions were broadened. Request logs omitted tested sensitive markers, but no durable account change audit trail was found.
- Both review inventories ran on synthetic data. All four temporary databases and both restricted-role fixtures were removed and verified absent. The private server stopped and the temporary directory was removed. Only sanitized evidence and the read-only query were retained. No application code, migration, Git history or deployment changed.

**Step 8 recommendation, awaiting approval.** Demonstrate a least-privilege authentication path on a dedicated isolated database. Require successful normal login and account checks alongside denials of arbitrary password-hash reads and privileged writes. Keep approval provenance, persistent token invalidation, audit coverage, real reconciliation and hosted verification open.

### Real account reconciliation procedure

This is a proposed operator procedure. No real account was examined or changed in Step 7.

1. **Authorize and scope the review.** Have the service owner name the reviewer and a separate decision maker, define the approved source, date, scope and handling rules, and confirm recovery arrangements. Use a read-only session on a protected, approved snapshot or review environment. Verify the project reference against the deployment inventory. Do not rely on a project name. Keep live connections out of this testing workflow.
2. **Establish inventory completeness.** Have the owner check that permissions and RLS allow a complete review. Reconcile counts against an independent identity inventory. Run the read-only candidate query below and the membership inventory in section 4 of the security guide where the column exists. The candidate query returns internal IDs and flags. It omits names, email values, credentials, media and feedback. A null verification state requires review. Restrict outputs to the approved reviewers and never paste them into Git, chat or public tickets.
3. **Validate administrators.** For platform administrators, independently confirm identity through a verified organizational channel, the appointment record, named sponsor, continued business need, scope and expiry. For each college administrator, verify identity with an institution owner using a known contact, match the exact institution ID and require the intended single college administrator membership. Cross-check the inverse list of privileged memberships against account roles. Flag orphaned or multiple memberships, unknown roles, mixed student or mentor profiles, former staff, stale grants, shared identities and demo accounts. The current resolver selects the first matching membership. It cannot certify multiple grants.
4. **Validate mentors individually.** Match the person and profile to independent identity evidence and the authorized mentor roster. Check eligibility, consent or safeguarding requirements under the organization's policy, current authorization, prior approval provenance and active assignments. Distinguish intake preference from verification. A cross-college assignment alone is expected. Record a separate decision for each mentor, including already verified mentors. Never infer approval from registration, existing assignments or a historical flag. Identify students needing reassignment before any approved restriction.
5. **Investigate inconsistencies.** Compare normalized duplicate email matches with a directory identifier and known aliases under controlled access. Check inactive accounts with active grants, duplicate profiles, unexpected role changes, missing or conflicting approvals, and open assignments to ineligible mentors. Reconcile against change records. Escalate unmatched grants to the security owner. Do not automatically merge, approve, delete or demote. Hold unresolved privileges out of the release decision.
6. **Handle revocation under separate authorization.** Record the reason and approval first. A designated operator should restrict the specific account or remove the specific grant, membership or verification, coordinate reassignment, and check all active sessions. Where the application lacks durable revocation, maintain the restriction until outstanding tokens expire or approved server-side invalidation is verified. Evaluate signed grants separately and arrange provider containment if necessary. Never restore a prior privilege while old tokens could silently regain it. Use independent read-back and synthetic allow and deny tests before closing a case.
7. **Keep an accountable record.** In an access-controlled, tamper-resistant ledger record the case ID, UTC time, actor, reviewer, authorizer, subject ID, institution and scope, event, previous and new states, reason, evidence references, outcome, correlation ID, session and media containment, follow-up owner, verification time and exception expiry. Apply the organization's retention policy. Exclude credential values, hashes, tokens, raw identity documents, signed URLs and recording contents. Require reconciliation totals, explicit exceptions and owner sign-off before rollout.

#### Supplemental inventory

This query was exercised on synthetic fixtures with and without the verification column. It returns review candidates and compares email values without emitting them. It cannot establish appointment authority or detect every alias. Use the reviewed membership inventory above to check individual institution IDs after schema preparation.

```sql
-- Synthetic verification complete. Use only in an independently authorized review.
-- Restrict results to reviewers. No adjudication or changes are performed.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
WITH u AS (
  SELECT id, role, "isActive",
         count(*) OVER (PARTITION BY lower(btrim(email))) AS email_matches
  FROM public.users
), a AS (
  SELECT "userId", count(*) FILTER (WHERE role='college_admin') AS admin_count,
         count(*) FILTER (WHERE role NOT IN ('student','college_admin')) AS unknown_memberships
  FROM public.org_memberships GROUP BY "userId"
), m AS (
  SELECT p.id, p."userId", (to_jsonb(p)->>'isVerified')::boolean AS approved,
         EXISTS(SELECT FROM public.mentor_assignments x
                WHERE x."mentorId"=p.id AND x."endedAt" IS NULL) AS has_assignment
  FROM public.mentor_profiles p
)
SELECT u.id, u.role, u."isActive", u.email_matches,
       coalesce(a.admin_count,0) AS admin_count,
       coalesce(a.unknown_memberships,0) AS unknown_memberships,
       m.id IS NOT NULL AS mentor_profile, m.approved, m.has_assignment,
       s.id IS NOT NULL AS student_profile
FROM u LEFT JOIN a ON a."userId"=u.id
LEFT JOIN m ON m."userId"=u.id
LEFT JOIN public.student_profiles s ON s."userId"=u.id
WHERE u.role <> 'student' OR u.email_matches>1 OR m.id IS NOT NULL
   OR a.admin_count>0 OR a.unknown_memberships>0 OR s.id IS NULL
ORDER BY u.id;
ROLLBACK;
```

### Step 8 — Restricted authentication and permanent session revocation

**30 December 2026 UTC · Local verification only · Phase 01 PARTIAL**

#### What changed

Step 7's application tests used an owner connection. Its restricted login could update the rate counters and read four mentor columns. The next Prisma `user.findUnique` fetched the complete user, including the password hash, without a users grant or matching RLS policy. PostgreSQL rejected it. Fastify mapped the denial to HTTP 503 before bcrypt. The original signing helper also fetched full user and profile records. The old JWT had role and profile claims with an expiry but no persistent sign-in identifier. Logout cleared browser state. Restoring an active flag, role or verification made an old signature sufficient again.

One private PostgreSQL schema now handles verification and sessions. This avoids a second service and keeps credential rows inaccessible to the runtime login. An account version alone would sign out other devices on a single logout. A denylist would require retaining and checking revoked identifiers, and a shorter lifetime alone leaves a replay window. A positive session record provides single-device logout, bulk invalidation and an expiry check in the same query as the existing current-account check.

| Stage | Operation and effective permissions |
| --- | --- |
| Before parsing | Fastify reserves global and source-IP windows. The runtime needs database CONNECT, public USAGE, SELECT/INSERT/UPDATE/DELETE on `public.auth_limits` and a backend-only RLS policy covering these operations. Deletion reclaims expired counters. |
| Validation and budget | Strict Zod email normalization and password validation reject null bytes and inputs over 72 UTF-8 bytes. Per-account reservation precedes verification. Existing windows use HMAC keys, atomic upserts, conditional release and HTTP 429. Failure to reach PostgreSQL fails closed. |
| Lookup and comparison | A bound Prisma query calls `sf_auth.login(text,text,integer)`. Only the dedicated function owner reads users.id, email, name, role, isActive and passwordHash. pgcrypto runs one bcrypt comparison, including dummy work for unknown or unsupported credentials. Only an active account with a valid role and required profile may sign in. Pending mentors receive 403 after a correct password. Incorrect or disabled credentials receive 401. Valid credentials release their account reservation. |
| Session issuance | Login serializes the final check with identity changes, rechecks the same email and hash, and inserts a database-generated UUID, user foreign key and expiry. The API signs HS256 with sub, role, email, applicable profile ID and sid. The response contains a bearer token and a limited public user object. Student registration uses this same sign-in path after creating the account. Public mentors receive 202 with no session. |
| Protected requests | Verify signature, algorithm, subject, role, expiry and UUID shape. One call to `sf_auth.resolve(uuid,text,boolean)` matches sid plus user ID and unexpired session, and checks live status and mentor verification. Authorization uses current profile IDs and requires the role to match. The extra profile projection is requested only for `GET /api/auth/me`. Credentials and session handles are excluded from that response. |
| Logout | `POST /api/auth/logout` verifies the signed token and invokes `sf_auth.logout(uuid,text)`, deleting only that pair. Valid repeats return 204. Invalid or expired tokens return 401. The shared browser handler calls the backend, then clears identity, caches, token, language and activity outboxes. A transport/server failure produces an explicit warning because remote revocation is unconfirmed. Logout on all devices would be a separate product decision. |

Four private functions run as `skillflex_auth_owner` with fixed `pg_catalog, pg_temp` search path, qualified application and extension objects, typed parameters and no dynamic SQL in their bodies. Only the migration loops over a fixed, identifier-quoted table list. The owner is NOLOGIN, NOINHERIT, non-superuser, has no administrative attributes, parent roles or BYPASSRLS, and owns the private schema, table and functions. The runtime must never inherit or be allowed to assume that owner. It gets schema usage and three execute rights through `skillflex_auth_api`. PUBLIC, anonymous and client roles must have no path to those rights. The trigger function is private. No application role receives session-table access. RLS is enabled on sessions. The private table owner performs its DML.

The owner has REFERENCES on users.id, extension execution for crypt and gen_salt, and six owner-only SELECT policies that allow row lookup within these column grants. In addition to the users columns above, these cover student_profiles (id, userId, cohortId, preferredLanguages), mentor_profiles (id, userId, headline, bio, languages, skills, maxActiveStudents, isAcceptingStudents, isVerified), org_memberships (userId, orgId), organizations and cohorts (id and name). The role has no UPDATE grants on those records. The earlier four mentor-column grants on the synthetic runtime were retained for comparison and are unnecessary for the new login functions.

Seven triggers cover changes to user ID, email, password hash, role or active state, membership creation/removal/reassignment or role changes, profile creation/removal/ownership, cohort changes and mentor verification. Both affected principals lose sessions when a link moves. The users foreign key cascades deletion. Session removal and the change commit or roll back together. Advisory transaction locks serialize issuance and revocation per principal. Login requires READ COMMITTED. Use READ COMMITTED for changes too. The trigger rejects REPEATABLE READ and serializable transactions may require retry. Do not disable triggers, truncate identity tables, or restore historical sessions into a serving database. Unrelated profile edits and mentorship switches retain the session. Recording access still depends on the current assignment. Already signed media links retain their separate expiry.

#### Migration and recovery runbook

1. Obtain approval for an empty, dedicated target first. Keep both the live project named `skillflex-staging` and the unrelated `kachra` public schema out of this procedure. Confirm the database, server version, owners, network routes, jobs, backup boundary and isolated recovery destination. Require verified TLS for remote connections. Prevent statement, parameter, trace and body capture in the database, pooler, logs and APM. Bind credentials only. Set PostgreSQL `log_parameter_max_length` and `log_parameter_max_length_on_error` to zero. Confirm error logging cannot capture credential literals. No production values belong in notes.
2. Apply the existing base schema, hardening, mentor verification and rate-limit SQL first. Inventory reserved schema, policy, function and trigger names and effective role memberships. Stop on unexpected objects. Require trusted ownership and no untrusted CREATE on public, extensions or sf_auth. Install pgcrypto under extensions if absent. If installed elsewhere, stop and obtain a reviewed compatibility plan. Do not move a shared extension. Review bcrypt compatibility privately. The migration handles bcryptjs 2a and normalized 2b/2y with costs 04–14. Unsupported legacy credentials need an approved recovery path. No automatic password or mentor changes.
3. A separate authorized database operator creates the two dedicated roles once. The following describes a fresh isolated installation. The migration operator needs the public table and policy rights, permission to create the schema and ability to SET ROLE to its owner. The operator must review any existing grants, including default privileges and cluster-wide memberships.

```sql
CREATE ROLE skillflex_auth_owner NOLOGIN NOINHERIT;
CREATE ROLE skillflex_auth_api NOLOGIN NOINHERIT;
CREATE SCHEMA extensions;
CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
```

4. With a tested backup and limited lock timeout, run `psql -X --single-transaction -v ON_ERROR_STOP=1 -f packages/db/prisma/add-auth-sessions.sql` on the approved migration connection. This standalone SQL is outside Prisma's public schema. A Prisma push alone cannot install it. Check all six policies, seven triggers, four function ACLs, expiry and user indexes, table ownership, RLS, record preservation and privileged-role separation before enabling traffic. No existing user rows are rewritten. The migration does not grant business or operator rights to the API.
5. Grant the API group only to the reviewed runtime login, with no admin option. Limit its database access. For a fresh isolated role called `sf8_login`, the following is the authentication minimum after database CONNECT. Review pre-existing policies first.

```sql
GRANT skillflex_auth_api TO sf8_login;
GRANT USAGE ON SCHEMA public TO sf8_login;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.auth_limits TO sf8_login;
CREATE POLICY sf_runtime_limits ON public.auth_limits FOR ALL TO sf8_login
  USING (true) WITH CHECK (true);
```

6. Keep sf_auth outside exposed API schemas. Use a restricted runtime DATABASE_URL, an independent high-entropy JWT_SECRET shared by validating instances and JWT_EXPIRES_IN as an integer with s/m/h/d suffix from one second through 30 days, default 7d. Existing AUTH_* window settings still apply. No new runtime secret is required. Drain old validators and clients in a coordinated cutover, rotate the signing secret and force fresh login. Legacy sid-less tokens are rejected. Older validators could otherwise accept revoked tokens. Ensure private media signing and counter-key rotation are coordinated where the signing secret is shared.
7. Before commit, roll back on any error or mismatch. After commit, isolate traffic, preserve incident evidence, and prefer a forward repair. If recovery is required, restore a verified backup separately, compare records and account changes, reapply reviewed SQL, clear restored sessions under operator control and rotate the signing secret before returning traffic. Reconcile intervening changes and test both acceptance and denial. Do not roll back to stateless validators. The isolated exercise used a PostgreSQL database-template copy on the same cluster. Provider snapshots, off-site copies, PITR and media recovery need separate evidence.

#### Approval, audit and remaining risks

Trusted provisioning remains an external operator action. No public or college-admin API grants administrative roles or approves mentors. Only an explicitly designated identity reviewer and authorized database operator should approve or revoke access with an independent record of identity, affiliation, scope, evidence, prior and new state, actor, time, reason and ticket. Confirm the real operator roster separately. Keep the Step 7 reconciliation procedure. Never bulk-approve existing mentors. The development seed is unsuitable for shared databases.

New API messages distinguish issued sessions, rejected logins, pending approval, invalid tokens, refused sessions and logout outcomes. The database trigger emits source table, operation and deletion count. It can emit on an eventual rollback. These messages cannot prove a committed, attributed approval. Durable actor and decision history, protected retention and denied-access attribution remain missing. No password, raw JWT, sid, hash or recording is needed for these events.

The restricted login is a backend trust boundary. Direct SQL access to its verification function could bypass HTTP budgets, and this role can maintain the counter table. Protect its credentials, network path and pool, restrict connection counts and monitor resource use. PostgreSQL now pays the bcrypt CPU cost. Measure load before rollout. Expired sessions are refused and up to 50 expired rows are reclaimed per successful sign-in. Monitor accumulation. A committed revocation protects subsequent authorizations and cannot recall an in-flight response or a separate signed media grant. Local browser token storage still requires XSS controls.

This step only added authentication rights. The restricted role exercised login, identity resolution, logout and throttling. Registration, assignments, evaluation, attendance, media and other business-route tests used the separate local fixture owner. The limited role cannot perform arbitrary business queries or signup writes. Map and test those paths independently before selecting deployment grants. Do not substitute a database owner for the runtime role.

#### Repeating the local checks

Use a private, socket-only disposable PostgreSQL cluster with local test authentication and no external listeners. Keep the socket in a private directory directly under /tmp. Prepare an empty `phase8_auth` template with the current public application schema and both prior Phase 01 scripts. Leave extensions and sf_auth absent in the template. Create the two dedicated roles above, a restricted inheriting LOGIN named sf8_login with membership in skillflex_auth_api, and NOLOGIN anon and authenticated test roles. The test uses a local postgres fixture operator. Set NODE_ENV=test and AUTH_TEST_ADMIN_URL pointing to that template and socket. Run `node --import tsx --test tests/auth-sessions.test.mjs`. It creates uniquely named databases, tests rollback and recovery and drops its own copies. Independently verify disposal and remove the dedicated cluster. Run the other suites separately with their documented database guards. The main application suite requires the new SQL installed before login.

#### Step 8 verification results

The five Step 7 failures were reproduced before editing. The original restricted login returned 503 at the users lookup. Chromium cleared storage without contacting the API. All three old tokens worked after restoration. The status sequences below use the same token throughout each change.

| Synthetic case | Before | After |
| --- | --- | --- |
| Restricted sign-in | 503 | 200 for student, verified mentor, scoped college admin and platform admin |
| Chromium logout, reload and copied-token replay | Zero logout calls, replay 200 | One call, 204, local state cleared, replay 401 |
| Student active → inactive → active | 200 → 401 → 200 | 200 → 401 → 401, fresh login 200 |
| Platform admin → student → platform admin | 200 → 401 → 200 | 200 → 401 → 401, fresh login 200 |
| Verified mentor → revoked → reapproved | 200 → 403 → 200 | 200 → 401 → 401, fresh login 200 |

| Final local run | Result |
| --- | --- |
| `npm run test:security` | 24 passed, including Fastify security, activity and attendance, timing, edge configuration and PostgreSQL integration |
| `node --test tests/migrations.test.mjs` | 1 passed against the pre-Phase 01 schema |
| `node --import tsx --test tests/auth-sessions.test.mjs` | 14 passed on PostgreSQL 19.0, with actual restricted connections, separate operator, independent API process and restarted peer |
| Automated total | 39 passed, 0 failed, 0 skipped, 0 cancelled. No hosted checks counted |
| Production build | `npm run build` passed, including Prisma generation, all four workspace TypeScript checks, API bundle and Vite. Nonfatal Rollup annotation and chunk-size warnings |
| Browser | Chromium 156.0.8078.79 with a local production web build, loopback API and synthetic student. Logged in, used Exit, confirmed removal, reloaded and replayed a copied token |
| Dependency audit | `npm audit --json` and `npm audit --omit=dev --json` each reported zero findings |

The first restricted run passed 10 of 12 tests. Two received 429 after three deliberate failures shared a fixture. Separating the accounts kept enforcement intact. The second run passed 12 of 13. The JWT library overrode a supplied exp with its configured lifetime. The test now backdates iat and verifies the expiry before making the request. All 13 passed, followed by 14 of 14 after adding the database event test and enabling RLS on the private sessions table.

- Real test logins replaced fabricated credentials in attendance integration. Pending enrollment still returns 202 and cannot sign in before approval. Public administrator provisioning, privileged field injection, direct media access, assignment submission, human review, signed expiry, switches, cross-institution mentorship, support and authentication throttling all retained their tested behavior. A removed session now returns 401. Pending login with correct credentials remains 403.
- Incorrect, unknown, disabled, malformed, modified, legacy, expired, wrong-role and wrong-subject cases were rejected. Separate database expiry was enforced. Repeated logout was safe. A second session survived logout on the first. The peer returned 200 before logout and 401 afterwards. The new process still returned 401 and accepted the unaffected session. Membership, email and password restoration required fresh login. A transactional reversal preserved the session, while an overlapping sign-in and committed verification change left it invalid.
- Eleven restricted SQL operations returned insufficient privilege (42501). They covered credential and full-user reads, role and mentor edits, membership deletion, session reads/deletion, assuming the owner, creating roles, creating private objects and calling the trigger directly. The fixture had RLS on all 32 public tables and on the new session table. The suite verified function owners, paths and anonymous/client denial.
- Synthetic records across 32 public tables were compared in memory on rollback, double application, backup copy restoration and reapplication, including five users, a membership, mentor assignment, assignment, media metadata, submission and feedback. Reapplying with a live session preserved it. No raw records were exported.
- An automated scan of 667 structured records from the final API, restricted and browser runs found zero matches for tested JWT, bearer, database URL, hash, password-field, authorization, signing variable, signed query and UUID patterns. Database messages were checked through a local notice listener, including two events in one transaction. Hosted log capture and retention are unverified.
- Cleanup removed all synthetic accounts with the disposable databases. The restricted suite removed its working, backup and recovery copies. Five remaining dedicated databases and six roles were dropped. An independent new connection reported zero extra databases, roles, public/private application tables and other database clients. The cluster stopped, socket and PID disappeared, and private scratch data and raw logs were removed. Shared staging and production were untouched.

#### Files changed in Step 8

| Paths in the repository | Change |
| --- | --- |
| `packages/db/prisma/add-auth-sessions.sql` | New private schema, sessions, indexes, restricted grants, policies, functions and triggers |
| `packages/db/src/index.ts` | Stop Prisma from printing raw diagnostic context. API errors retain sanitized codes |
| `apps/api/src/lib/auth.ts`, `apps/api/src/modules/auth/routes.ts` | Session-aware sign-in, registration token, identity, verification, logout and event logging |
| `apps/api/src/lib/env.ts`, `.env.example`, `packages/shared/src/contracts/index.ts` | Shared lifetime bounds, safer connection example and credential validation |
| `apps/web/src/lib/api.ts`, `apps/web/src/lib/auth.tsx` | Logout request and local cleanup, failed-confirmation warning and stale-response guards |
| `apps/api/src/modules/activity/integration.test.ts`, `tests/security.test.mjs` | Use real session issuance and require rejection after privilege changes |
| `tests/auth-sessions.test.mjs`, `tests/session-peer.mjs` | New isolated PostgreSQL, permission, recovery, audit, independent-process and revocation tests |
| `AGENTS.md`, `CHANGELOG.md`, `PROJECT_CONTEXT.md`, `PROJECT_STATUS.md`, `HANDOFF.md`, `docs/phase-01-security.md` | Preserve earlier history, update prerequisites, evidence, limitations and approval boundary |

**Recommended Step 9, awaiting approval.** Perform a read-only preflight on a new, empty, non-production PostgreSQL target dedicated to SkillFlex. Verify ownership, isolation, extension placement, effective role memberships, TLS, logging redaction and an independent restore destination before any migration. Then rehearse recovery and map the minimal database rights for student and mentor registration and the application routes under real restricted connections. Verify denial as well as success across hosted instances. Do not use either existing project for this work. No Step 9 work has begun.

## 5. Hosted verification gates

Steps 5 and 6 verified migration rollback, logical recovery and scoped SQL access in private schemas. A persistent staging environment has not been verified. Steps 2 and 3 involved the database now identified as live. The application connection, private bucket, actual ingress and account inventory remain unverified. The repository defaults do not establish deployed settings. Keep secrets in backend platform bindings and out of Vite, logs and Git.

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

## Step 9 — Restricted business workflows

**30 December 2026 UTC · Phase 01 PARTIAL · Integration on hold**

The final local regression run passed **45 of 45 tests**. An additional scenario exposed a pre-existing product defect. After a mentor reviewed a submission, two successive replacement videos were accepted against the same record. Both requests for another human evaluation failed. Keep the one-resubmission policy open for Phase 02. No change was made to evaluation or submission behavior.

**Hosted verification is blocked.** The workspace had no STAGING_DATABASE_URL or confirmed dedicated hosted target. The project called skillflex-staging serves production. Kachra contains unrelated data. Neither was contacted. No real account, cloud project, deployment or Git history was changed.

Workspace exports include SkillFlex-Phase-01-Step-09.md, SkillFlex-Phase-01-Step-09-evidence.json and SkillFlex-Phase-01-Step-09-permission-matrix.md. See tests/restricted-business.sql for the local permission list.

### Database preflight

| Check | Local result | Hosted result |
|---|---|---|
| Identity and transport | PASSED · PostgreSQL 19.0, dedicated local cluster, no TCP listener, private Unix socket. TLS NOT APPLICABLE on this socket | BLOCKED · verify target ID, owners, isolation, jobs, certificate chain, host name and enforced TLS |
| Schema and migrations | PASSED · legacy Prisma schema from 26a7135, hardening and activity partial index, mentor verification, authentication counters, pgcrypto and private session SQL. Standalone SQL scripts outside a Prisma migration ledger | BLOCKED · no actual migration ledger, drift comparison, extension placement or server-version evidence |
| Constraints and indexes | PASSED · 32 primary keys, 50 foreign keys, 195 not-null constraints, 92 public indexes. No invalid indexes or unvalidated public constraints. Active mentor, open lesson, retention, counter expiry and both private session indexes present | BLOCKED |
| RLS and grants | PASSED for local service boundaries · RLS on 32 public tables and private sessions. Seven identity triggers, three callable session functions, 67 business policies. No owner membership, bypass, superuser, role creation or database creation for sf9 | BLOCKED · effective inherited rights and tenant isolation need review |
| Recovery | PASSED for synthetic rehearsal · legacy rollback, session migration rollback, template-copy restore, preserved rows and repeated application. Rebuilt the business database from an empty template, ran the test grant script with rollback then twice with commit | BLOCKED · no managed snapshot, independent off-site restore, media recovery, PITR or recovery time measurement |

For hosted work, configure a dedicated non-production STAGING_DATABASE_URL securely, with separately controlled migration and runtime access. Provide target identification, a verified independent restore destination and the backup method. Start with read-only metadata, verify separation from production and confirm log redaction before sending credentials to the authentication functions. Do not substitute either known project.

### Business workflow verification

PASSED means the indicated synthetic API or service scenario succeeded. Browser coverage is limited to the student login and logout flow. The inventory follows 16 API modules, Prisma models and React routes, including the account, administrator, mentor console, student learning, practice, progress, support and live views. The matrix lists all 80 business route templates. Seventy-nine produced at least one 2xx locally. Provider upload completion was exercised only for negative responses. Route reachability does not establish every data or authorization branch.

| Area | Result | Evidence and limits |
|---|---|---|
| Student enrollment, consent and college association | PASSED | Registration 201, normalized duplicate 409, invalid inputs rejected, matching organization and initial mentor returned |
| Login, identity and account view | PASSED | Correct credentials and current profile, browser sign-in and reload, active role enforced |
| Student identity editing | NOT IMPLEMENTED | No dedicated student identity update route. Account display, consent and export are separate |
| Curriculum and weekly assignment | PASSED | Tracks, lesson, assignment and my-week endpoints |
| Camera, microphone and real mobile capture | BLOCKED | Synthetic upload bytes only. No physical-device claim |
| Private assignment recording metadata, local upload and streaming | PASSED | Ownership, media kind, range handling, signatures, expiry and unrelated user rejection |
| Hosted direct upload, completion and private bucket policy | BLOCKED | Local unsupported completion 400 and wrong owner 404. R2 and Supabase storage unverified |
| Submission and history | PASSED | Student-owned ready media, queue, individual assignment and personal submission list |
| One-resubmission limit | FAILED | A second replacement also returned 201 with the original submission ID |
| Mentor feedback and history | PASSED | Human rubric and written review, student feedback list and detail. Former mentor retained text without a new playback link |
| Weekly plans | PASSED | No-feedback response, generation from human feedback, history, checklist update and unrelated student 404 |
| Mentor discovery, initial matching and switching | PASSED | Verified profile and directory, pending hidden. Automatic assignment did not prevent switching. Immediate retry and seven days minus one minute returned 429. Seven days plus one minute returned 200 using synthetic timestamps |
| Activity and attendance | PASSED | Four-minute defaults, feature gating, starts, checkpoint races, status, finish, other student denial, join, attendance review, stale revision 409 and report isolation |
| Practice, battles and progress | PASSED | Effort records, summaries, progress and leaderboard. No machine evaluation of submissions |
| Notifications | NOT IMPLEMENTED | No persistent notification model or delivery API identified |
| Support chat and history | PASSED | Local fallback, support records and throttling. Hosted model generation BLOCKED without live provider verification |
| Mentor application and login | PASSED | Pending registration 202 and login 403, verified login 200, privilege injection rejected |
| Mentor profile, students and load | PASSED | Allowed headline edit, blocked role or approval fields, student roster, own load and platform aggregate |
| Assignment review, playback and cross-college mentorship | PASSED | Verified mentor reviewed assigned students across two institutions. Unassigned, former and revoked mentors lost access. Previously issued grants remain subject to their own expiry |
| Resubmission evaluation | FAILED | Both fresh feedback attempts returned 409 because earlier feedback remained attached |
| Live classes | PASSED | Create, edit, detail, student browse and schedule, register, deregister, start, join, end, cancel, authorized attendance and mentor review |
| Lecture recordings | PASSED | Publication through both creation paths, attachment, withdrawal, institution visibility, playback and watch progress |
| Real external meeting transport | BLOCKED | Join and attendance API exercised. No third-party call or device test |
| Separate one-to-one booking service | NOT IMPLEMENTED | Availability and live-session models have no matching booking API |
| College administration | PASSED | Login, scoped subscription, roster, cohort creation, academic report, attendance and analytics data. Unaffiliated admin denied, roster isolated, college admin denied platform operations |
| Arbitrary student edits and privileged provisioning dashboard | NOT IMPLEMENTED | College role has roster and cohort operations. No public administrator provisioning or mentor approval UI |
| Platform administration | PASSED | Login, organization and trial subscription creation, track and assignment creation, mentor health. No account-management features added |
| Mentor verification revocation, identity restoration and logout | PASSED | Revoked access stayed invalid after reapproval, reactivation and role restoration. Copied token rejected after logout on both processes and a restarted peer. Independent sign-in survived |
| Throttling | PASSED | Database-backed counters, failure budgets, shared ceilings, concurrent attempts, cooldown and spoofed forwarding headers in local tests |
| Consent and personal export | PASSED | Read, append grant, export, withdrawal and seven-day retention timestamp on synthetic media |
| Retention and activity jobs | PASSED | Both internal endpoints returned 401 without authorization and 200 with a temporary local secret. Expired local media purge matched the stored path. No timed scheduler or aged checkpoint deletion count claimed |
| Hosted scheduler and proxy chain | BLOCKED | No deployed scheduler or real ingress exercise |
| Assignment AI grading | NOT APPLICABLE | Human review is mandatory. Support and feedback-derived planning remain separate |

### Permission investigation

The Step 8 authentication role could verify credentials but lacked business reads. Direct requests for users, organizations and assignments initially failed with PostgreSQL 42501. Full related-user projections would have read password hashes. The affected modules now select only needed name, role, active state, email, identity and relationship fields. The runtime never receives password hash SELECT, user UPDATE or mentor verification UPDATE.

The local SQL fixture grants named operations and columns to sf9. It preserves RLS and limits new identities to active students and mentors, memberships to students and mentor registration to unverified profiles. Prisma supplies default fields including timestamps. Missing defaults, explicit media duration and the activity cleanup DELETE produced early permission failures. Corrections were checked on a fresh database. The checkpoint policy requires a finalized or cancelled session, a retained summary and a seven-day age threshold. A checklist test originally had no actionable item. Adding a synthetic mentor next step fixed the fixture.

Fifteen direct SQL checks denied credential and session reads, privileged changes, approval, administrative inserts, evidence deletion, feedback rewriting, owner assumption and schema creation. A separate operator created synthetic fixtures, changed account states and inspected results. Restricted application connections ran the business operations. No role gained database ownership or bypass rights.

**Important limit.** The SQL under tests is a local verification fixture. Its ordinary business policies grant a trusted backend access across tenants. A stolen service connection could read business records or alter permitted rows without Fastify actor checks. The profile cannot prove database-enforced tenant isolation or a mathematically minimal set of grants. Keep it off hosted databases. Review narrower projections, guarded operations for privileged writes, role separation and the seven-day cleanup setting before deployment. Authentication functions still require protected bind parameters and verified encrypted remote transport.

### Test accounting

| Run | Final result |
|---|---|
| npm run test:security | 29 passed, including the previous 24 and five new cases |
| node --import tsx --test tests/auth-sessions.test.mjs | 14 passed, including independent processes, restart, session restoration and recovery |
| node --test tests/migrations.test.mjs | 1 passed |
| node --test tests/business-boundaries.test.mjs | 1 passed, 15 denial assertions |
| Automated total | **45 passed, 0 failed, 0 skipped, 0 cancelled** |
| Chromium 156.0.8078.79 | Login, Exit, local clearing and reload. Identity returned 200 before logout, logout returned 204 and copied-token replay returned 401 |
| npm run build | Prisma generation, four TypeScript workspace checks, API bundling and production web build passed |
| npm audit and npm audit --omit=dev | Both returned zero findings after retrying registry access |

**Separate diagnostic run excluded from the total.** A temporary modified sequence ran 16 tests, 14 passed and two failed. Replacing the attachment invalidated a later expectation that the old media remained available, returning 404, and interrupted preparation for the purge assertion. Both passed in the unchanged sequence. The distinct product findings came from the two accepted replacements and two evaluation conflicts. The existing upsert keys on assignment and student without an attempt limit. The existing feedback uniqueness check prevents another evaluation. Preserve this as a Phase 02 issue for attempt history, one allowed replacement and independent human re-review. No business-rule change was made.

### Reproduction, files and cleanup

Use only a private disposable socket-only cluster, port 55409, socket directory /tmp/sf9.<random alphanumeric suffix>, with a separate local operator. Prepare the Step 8 empty phase8_auth template and phase_migrations legacy database. Create phase_tests from the empty template with RLS enabled on every application table, pgcrypto under extensions, and the Step 8 session script. The dedicated LOGIN sf9 inherits skillflex_auth_api and has the counter-table DML and backend policy described in Step 8. Apply tests/restricted-business.sql transactionally. For the main suite set NODE_ENV=test, SF_LOCAL_FIXTURES=1 and matching DATABASE_URL and TEST_DATABASE_URL for sf9 on the private socket. The guarded fixture client uses the local operator only for synthetic setup, verification and teardown. Run the two Step 8 suites with their separate documented URLs. No hosted credentials are needed for these local tests.

Changed nine API projection files under apps/api/src/modules, covering consent, feedback, live, mentorship routes and service, orgs, plans service, progress and submissions. Updated activity/integration.test.ts and tests/security.test.mjs. Added tests/business-boundaries.test.mjs and tests/restricted-business.sql. Updated six project memory files. The evidence contains exact paths. Earlier changes on phase-01-staging-security at bed9c83 remain uncommitted.

The authentication suite dropped its copies. Removed the four remaining synthetic databases and six roles, including both business test runs. A new control connection counted zero extra databases, roles and other clients. The server stopped and its socket and PID disappeared. Shared resources were untouched.

### Recommended Step 10 · Awaiting approval

Design and test a durable security audit trail in isolation. First agree on the authorized operator roster, required approvals, retention and reviewer access. Record administrator provisioning, role and institution changes, mentor approval and revocation, account activation and deactivation, session invalidation and denied privilege attempts. Capture a server-generated event ID and UTC time, authenticated actor or system identity, subject, institution, action, reason, ticket, outcome, request correlation, allowed before and after fields and affected session count.

Use an append-only protected table and a narrow writer. Couple successful changes to their database transaction. Capture denied attempts through an independent trusted path so a rollback cannot erase them. Keep reader, operator and writer permissions separate. Test spoofing, tampering, rollback, retries, concurrent changes, redaction and retention. Never include tokens, secrets, hashes, recordings or raw request bodies. Existing attendance audits, switch history and authentication logs do not provide this decision history.

**Stop here.** Hosted identity, TLS, recovery, permission scope, remote storage, provider and scheduler checks remain open. Step 10 and Phase 02 have not started.

## Step 10 — Durable security audit

**30 December 2026 UTC · Phase 01 PARTIAL · Local verification only.** The owner confirmed that trusted database operators alone decide mentor verification. No approval API or dashboard was added. No existing mentor was automatically approved. College and platform administrators have no new approval authority.

### Architecture and integrity

The standalone migration `packages/db/prisma/add-security-audit.sql` creates a private PostgreSQL schema outside Prisma's public model and exposed API schemas. It supplements the existing attendance and switch histories. A single events table uses a generated UUID, database timestamp, checked event type, actor ID and role, target ID, optional institution, outcome, optional enumerated reason, prior and new roles, and server-generated request correlation where available. There is no arbitrary metadata or body column. IDs have bounded formats. No foreign key cascades from application records into audit history. Deleting an account preserves its pseudonymous audit references.

Eight AFTER triggers cover session insertion and live deletion, users, memberships, mentor profiles, organizations, cohorts, tracks and assignments. The SECURITY DEFINER capture function runs in the original transaction. Audit errors abort the write, including privilege or verification changes and consequent session invalidation. An account change that affects multiple sessions emits one revocation per live session without retaining the session handles. Expired-session housekeeping is excluded. Login means the database issued a session, including student registration. Delivery to a browser is a separate step. Logout logs a successful removal only once, with a matching revocation. Restorations are classified from prior removals in retained history. No historical decisions are inferred or backfilled.

Fastify generates its own UUIDs and propagates transaction-local context on registration, authentication, logout and administrative writes. The administrator helper binds the authenticated actor and request within the same transaction. The trigger checks the current role. Existing middleware and membership checks remain responsible for authorization. A compromised backend with direct SQL access could supply application context, write permitted business rows or fabricate denial samples. Operator events use the database session identity. Require a unique named operator login rather than a pooled shared identity. Database owners, role administrators and superusers can alter history or triggers. Off-database integrity assurance was not implemented.

The response hook classifies failures using route templates and status codes. It records no URL or free-form input. Denied media and submission identifiers are checked against stored records. Earlier mentor assignment history distinguishes former mentors. A forbidden cohort lookup records the actual institution when the cohort exists. Missing and forbidden resources can share a denial category to preserve non-disclosure. Unknown and unverified logins are unattributed when no verified identity is available. Unauthenticated requests may be grouped. No routine successful resource reads are recorded.

The separate denial function accepts only a fixed code list and typed identifiers. A unique partial index permits one sample per category, UTC minute and one of 16 actor shards. Anonymous requests share one shard. This bounds stored duplicates across processes and restarts. Selected anonymous failures also have a one-second per-process throttle. This is sampled evidence, not a complete count of attempts. Colliding actors or targets may be omitted. A 200 ms function lock timeout limits lock contention. Denial logging failures preserve the original rejection and emit a rate-limited static warning. Alert on that warning. A shared database outage can still affect authentication independently.

### Operator procedure and deployment prerequisites

1. Only after approval, preflight an isolated target, confirm a recoverable independent backup, trusted schema ownership, effective grants, PostgreSQL compatibility, TLS, session pool semantics, log redaction and role separation. Never run on the live project or the unrelated public schema. Apply the prior Phase 01 scripts through add-auth-sessions.sql first. Never replay the historical staging SQL as setup.
2. A separate migration administrator must provision `skillflex_audit_owner` and `skillflex_audit_reader` as NOLOGIN NOINHERIT roles without parent roles, superuser, replication, database/role creation or RLS bypass. Never grant audit ownership or reader membership to application credentials. Check default privileges and reserved names. The migration account needs the schema, trigger and policy rights and authority to assume the owner. Run `psql -X --single-transaction -v ON_ERROR_STOP=1 -f packages/db/prisma/add-security-audit.sql` through the approved migration connection. Prisma generation or schema push alone is insufficient.
3. Verify RLS, the three secondary indexes, primary key, eight enabled triggers, ACLs, definer owners and fixed search paths, then test the actual login roles before admitting traffic. Runtime members of skillflex_auth_api receive schema usage and execute on the denial function only. No new runtime secret is required. Restrict public and client access and exclude sf_audit from PostgREST. The role and ID checks assume the existing SkillFlex vocabulary and simple opaque IDs. Review legacy IDs and login names before migration.
4. For a verified identity and authorized decision, use a named, independently approved database operator with scoped SELECT and UPDATE of the verification flag and matching RLS policies. Begin a transaction, use `SET LOCAL skillflex.decision = 'identity_verified'` or `'review_renewed'` for approval, or `'review_failed'` or `'access_withdrawn'` for revocation. Bind the reviewed profile ID and expected prior state in one conditional UPDATE. Require exactly one affected row. Roll back unexpected results. Commit only after checking the target and reason. A separate reader should confirm the event. Preserve supporting identity evidence and authorization tickets in the controlled review system outside the audit table. Do not set a session-wide reason or share operator identities. An approved profile must be revoked before transfer.
5. Never log SQL bind parameters, credentials, session handles, media signatures, recordings or raw request bodies. Restrict platform logs and confirm hosted redaction separately. Before commit, roll back on any error. After commit, isolate traffic and preserve history. Prefer a forward repair. Restore to an independent destination, reconcile missing events and account changes, remove restored sessions and rotate signing keys before service. Do not disable triggers to bypass a failed audit write.
6. No legal retention period was selected. The owner must approve purpose, reviewer roster, retention schedule, legal holds, export, archival, disposition and independent integrity controls. No application or reader DELETE privilege and no audit purge job were added. Existing recording and checkpoint cleanup does not remove this history. Monitor growth, failed writes, deduplication pressure and backup size.

### Verification and recovery

| Check | Observed result |
|---|---|
| npm run test:security | 30 passed, including restricted API, activity, protected-resource and administrative authorization scenarios |
| node --import tsx --test tests/auth-sessions.test.mjs | 21 passed, including migration rollback and replay, recovery, concurrent transactions, independent API peer and replacement process, audit permission and fault tests |
| node --test tests/business-boundaries.test.mjs | 1 passed with 15 restricted SQL denial assertions |
| node --test tests/migrations.test.mjs | 1 passed against the legacy schema |
| Automated total | **53 passed, 0 failed, 0 skipped, 0 cancelled**. All 45 earlier tests were rerun with eight additional cases |
| Browser | Chromium 156.0.8078.79, local production web build. API registration 201, browser login and identity 200, Exit 204, local storage cleared, signed out after reload, replay 401. Two session issues including registration, one membership, one logout and one live session revocation correlated |
| Build | npm run build passed including Prisma generation, four workspace TypeScript checks, API and web production bundles. Nonfatal Rollup annotation and chunk-size warnings |
| Dependencies | Full npm audit and npm audit --omit=dev each reported zero findings |

The test cluster used PostgreSQL 19.0 on a private Unix socket with no TCP listeners. The business API used sf9 and the independent authentication suite used sf8_login. Separate fixture operators prepared synthetic data. A named limited reviewer with only scoped mentor rights changed the approved flag while a separate read-only auditor confirmed both actor and reason. Public signup, profile injection and direct SQL were unable to approve mentors. A foreign cohort query returned 403 and recorded the correct institution. Protected media, assignment, former-mentor, rate-limit and administrative denials were observed.

The isolated rehearsal rolled back and reapplied the migration, compared existing public records, and restored a database copy made before migration. A separate populated history copy retained every audit row through restore and migration replay. Both copies were same-cluster PostgreSQL templates. A replacement API process rejected the logged-out session while the other sign-in survived. Previously stored login and logout evidence persisted.

A forced constraint error prevented role removal, deactivation, mentor revocation and logout. The state, prior audit count and current session were preserved. A separate forced denial-write failure kept HTTP 401 and generated one static warning. Malicious categories, oversized text and newline injection were rejected. Fifty repeated failure samples for one category and shard produced at most two records across a minute boundary. No raw credentials or private media were exported. The local business fixture contained 128 unique event IDs, mean row size 146 bytes, 131072 allocated bytes including indexes, and zero matches in a sensitive-pattern scan. Its sample excludes the separate authentication database. A million events at that mean would require about 146 MB of row data before indexes, WAL, bloat or backups. Successful events are not sampled.

During development a Prisma transaction type mismatch was corrected using the existing extended-client transaction type. An early failure test reused a subsequently approved mentor. The final test uses an unknown synthetic login and waits out anonymous suppression to verify the failure path. These intermediate attempts are excluded from final totals.

The test suites disposed of their cloned databases and reviewer roles. Three remaining databases and eight roles were dropped. A fresh control connection found zero extra databases, roles or other clients. The cluster stopped and the socket and PID were absent. No real users, hosted projects or shared staging infrastructure were touched.

**Cumulative recovery.** The baseline is 26a713578c12f9b8df8d2372624af7989b90f674. The starting review branch was phase-01-staging-security at bed9c8342cebc152fa9b91fcfe2084ac63dafff7 with local changes. SkillFlex-Phase-01-cumulative.patch combines the committed Phase 01 delta and uncommitted implementation, tests, SQL and memory files. Verify in a disposable checkout of the baseline with `git apply --check --index`, then `git apply --index` on the patch. Replay uses isolated Git objects and indexes. All 200 tracked and new files were compared byte-for-byte and executable modes checked. The patch covers 44 modifications and 25 additions. The evidence JSON records the final SHA-256, reconstructed tree and path inventory. Workspace reports are separate exports. No commit, push, merge or deployment was performed.

### Step 11 requirements · Awaiting approval

Keep Phase 01 PARTIAL. First obtain a dedicated empty, non-production target through secure STAGING_DATABASE_URL configuration, independently verified target identity, isolation from production routes and jobs, and a backup method with an independent restore destination. Confirm an approved operator and reader roster, authorization evidence, incident handling, log protection, audit retention and integrity requirements. Start with read-only preflight. Verify TLS, extensions, migration compatibility, ACLs, RLS, pool identity, trigger ownership, application-role isolation and parameter redaction. Only after explicit approval rehearse restore, transactional fault cases, concurrent hosted API instances, denial sampling, browser logout, ingress and private media controls on synthetic accounts. Capture evidence before considering integration. Never use the live database named skillflex-staging or the unrelated public schema in kachra.

The Step 9 findings on repeated submission replacement and blocked follow-up human feedback are unchanged. Preserve both for Phase 02. No Step 11 or Phase 02 work has started.

## Step 11 — Isolated hosted staging preflight

Planning only. The Step 10 recovery tree matched 460b6e4 against 26a7135. All 53 prior passes are local historical evidence. Proposed protected Vercel previews, dedicated Supabase session pool, private R2, independent backup and restore, and controlled HTTP jobs require approval. No hosted business ACL is approved. Preserve operator-only mentor decisions and both Phase 02 diagnostics. Phase 01 remains PARTIAL. Obtain owner decisions before setup or execution.

- [SkillFlex-Hosted-Security-Checklist](SkillFlex-Hosted-Security-Checklist.md)
- [SkillFlex-Phase-01-Step-11-Preflight](SkillFlex-Phase-01-Step-11-Preflight.md)
- [SkillFlex-Staging-Environment-Variables](SkillFlex-Staging-Environment-Variables.md)
- [SkillFlex-Staging-Setup-Guide](SkillFlex-Staging-Setup-Guide.md)

## Step 11.1 — Supabase capacity and eligibility

The read-only inventory verified one Free organization with both project slots used. The live project called skillflex-staging and unrelated kachra both count. Provisioning is blocked pending an eligible Free slot and separate approval. Suggest skillflex-p01-stg-db in Mumbai. Provider feature compatibility does not prove migration or restricted-role behavior on a new target. Phase 01 remains PARTIAL. See the [capacity report](SkillFlex-Phase-01-Step-11-1-Capacity.md).

### Staging database provider eligibility follow-up

The connected Supabase Free quota is exhausted across Owner/Admin organizations. A new organization under that same allowance adds no slot. Neon Free PostgreSQL 17 in Singapore is a conditional fallback for synthetic database rehearsal only. Account eligibility and hosted SQL behavior are unverified. Preserve production Supabase, leave both existing projects untouched and retain Supabase-specific hosted gates. Phase 01 remains PARTIAL. See the [provider comparison](SkillFlex-Phase-01-Staging-Database-Provider-Comparison.md).

### kachra read-only inspection · 2026-12-31

The owner canceled Neon and authorized read-only inspection. Kachra is a populated, separate Free project. The four existing public tables contain 16 records and three are enrolled in Realtime. Preserve the project and its ACLs. App owners, external dependencies, hosted Auth settings, capacity headroom and independent recovery remain unresolved. The shared public schema is unsuitable for full SkillFlex staging. The 53 local passes remain historical evidence. Phase 01 remains PARTIAL. See the [kachra inspection](SkillFlex-Phase-01-Kachra-Read-Only-Inspection.md).

## Step 11.2 — kachra backup and independent recovery

The owner selected kachra for possible staging reuse. Exported and encrypted the existing application with 16 rows, verified exact recovery of database state twice on network-isolated PostgreSQL 17, and checked the final artifact checksum. Managed Supabase recovery and durable owner custody are open. No destructive conversion, rotation, rename, migrations or deploy ran. Preserve production, the existing security implementation, the historical 53 passes, the cumulative patch and both Phase 02 diagnostics. Phase 01 remains PARTIAL. See the [backup report](SkillFlex-Phase-01-Kachra-Backup-Report.md) and [proposal](SkillFlex-Phase-01-Kachra-Repurposing-Plan.md).

## Step 11.3 — Staging database retirement

The approved cleanup retired four obsolete tables and three Realtime memberships on sjfhiemzegdrvgnpxefk after matching its live state to the verified backup. The resulting public application inventory is empty and the managed schemas, publication, roles and shared defaults remain. The organization is Free and the connector reports TLS 1.3. Rename and scoped credential work are pending. No SkillFlex migrations, deployment, or Phase 02 work occurred. Preserve the historical 53 passes, patch and resubmission issues. Phase 01 remains PARTIAL. See the [retirement report](SkillFlex-Phase-01-Step-11-3.md) and [clean baseline](SkillFlex-Staging-Clean-Baseline.md).

## Step 11.4 — Hosted database preflight and local rehearsal

**Session pooler follow-up.** The runner could not reach TCP 5432 or access the staging variable at runtime. Keep the migration hold until the exposed staging credential has been replaced, a verified TLS session confirms the authorized project, and separate login privileges have been demonstrated. See [retry evidence](SkillFlex-Phase-01-Step-11-4.md#session-pooler-retry).

The authorized empty staging database remains on Free in Mumbai, PostgreSQL 17.11 and connector TLS 1.3. Scoped credentials and management configuration were unavailable. No hosted writes or application tests ran. Local PostgreSQL 19 regression cases passed and the local PostgreSQL 17.12 logical archive restored independently with verified session and audit rollback. TypeScript and build passed. Development-inclusive audit reported three high findings through ws; production-only audit had zero findings. Resume Step 11.4 after credential and dashboard preflight. Do not start Step 11.5. Phase 01 remains PARTIAL. See the [Step 11.4 report](SkillFlex-Phase-01-Step-11-4.md).
