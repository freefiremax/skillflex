# Staging configuration register

Proposed only. Source of truth is apps/api/src/lib/env.ts, modules/auth/limits.ts, lib/media.ts and packages/db/src/index.ts. No live values checked. Use a staging-only vault and hosting project. Never place secrets in chat, source, screenshots, shell history, logs, public build output or VITE_* variables. The browser needs no service keys.

## Required on both protected API previews

| Variable | Staging value or procedure |
|---|---|
| NODE_ENV | production for hosted security validation. This describes runtime mode only. |
| DATABASE_URL | Vault secret. Use the new project's session pooler URL, user sf11_api with project suffix as shown in Connect, encoded unique password, port 5432, postgres database. Set connection_limit=1 and sslmode=require with sslaccept=strict for Prisma 6. Verify certificate trust and hostname rejection with the actual driver. Supply a trusted CA through supported server-only configuration if required. Stop on failure. |
| JWT_SECRET | Generate 48 random bytes in a password manager, encode as base64url. Same value on both staging instances for JWT and limiter HMAC. Never reuse outside staging. |
| JWT_EXPIRES_IN | 7d default, integer s/m/h/d up to 30 days. Test shortened expiry separately. |
| CORS_ORIGIN | Exact stable HTTPS origin for the test browser, no trailing slash, path or wildcard. Comma-separate only approved origins. Do not add general preview domains. |
| MEDIA_PROVIDER | r2 recommended, or supabase. Never local. |
| CRON_SECRET | Independent high-entropy secret for both HTTP jobs, generated like JWT_SECRET. Runner sends Bearer authorization over HTTPS. Never put it in a URL. |

## Select exactly one storage configuration

* R2 requires R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and explicit R2_BUCKET set to skillflex-p01-stg-media. Treat keys as secrets. Omit R2_PUBLIC_BASE_URL completely. Never inherit pymedia.
* Supabase requires SUPABASE_URL from the approved storage-only project over HTTPS, SUPABASE_SERVICE_ROLE_KEY from that project only and SUPABASE_STORAGE_BUCKET set to skillflex-p01-stg-media. No application DB service key. Omit R2 settings.

## Defaults and conditional controls

| Names | Values and scope |
|---|---|
| AUTH_LOGIN_FAILURES, AUTH_LOGIN_PER_IP, AUTH_LOGIN_WINDOW_SECONDS | 5, 100, 900 |
| AUTH_REGISTER_PER_IP, AUTH_REGISTER_WINDOW_SECONDS, AUTH_GLOBAL_PER_MINUTE | 30, 3600, 600. Keep identical on both instances. |
| ACTIVITY_TRACKING_ENABLED, ACTIVITY_COHORT_IDS, ACTIVITY_PHASE_SECRET | Start false. Enable only approved synthetic cohort IDs with a separate random phase secret. |
| ACTIVITY_SCHEDULER_ENABLED | Set false for previews. This controls the standalone Node timer only. |
| ACTIVITY_INTERVAL_SECONDS, ACTIVITY_SAMPLE_LATE_TOLERANCE_SECONDS, ACTIVITY_RECEIPT_GRACE_SECONDS, ACTIVITY_CLOCK_SKEW_SECONDS | 240, 30, 120, 5 |
| ACTIVITY_LESSON_IDLE_TIMEOUT_SECONDS, ACTIVITY_LESSON_MAX_DURATION_SECONDS | 1800, 14400 |
| ACTIVITY_CHECKPOINT_RETENTION_DAYS, ACTIVITY_SUMMARY_RETENTION_DAYS | 7, 365 defaults. Verify actual cleanup independently. Neither defines audit retention. |
| VERCEL | Platform supplies 1. Never emulate or set proxy headers yourself. Omit WORKER, CF_PAGES and CLOUDFLARE on Vercel. |
| SUPPORT_LLM_API_KEY, SUPPORT_LLM_BASE_URL, SUPPORT_LLM_MODEL, REDIS_URL, STORAGE_DIR, PORT | Leave unset for previews. No external AI, Redis, local uploads or listening server required. |

## Operator-only vault entries

STAGING_DATABASE_URL denotes read-only preflight access. STAGING_MIGRATION_URL, STAGING_BACKUP_URL and STAGING_RESTORE_URL are proposed operator aliases for separate credentials, never app inputs. Use a private connection service file with verify-full and trusted roots for PostgreSQL tools. Map migration access to DATABASE_URL only inside a dedicated approved Prisma process. Keep reader, named decision operator, backup decryption, storage backup and any preview automation bypass secrets outside the API. No separate audit writer key. Never supply local fixture flags or test URLs.

Limit access to named staff with MFA. Verify secret presence without echoing values. Rotate on exposure or teardown, invalidate sessions, revoke old storage and runner keys, and replace both previews together. JWT rotation also changes limiter keys. Remove obsolete deployments that retain old configuration.
