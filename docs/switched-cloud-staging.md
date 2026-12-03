# Switched Cloud Staging Runbook & Deployment Guide

This runbook covers deploying SkillFlex (including the four-minute activity & attendance upgrade) to an isolated **Switched Cloud** VPS for staging and load certification. Keep production deployments and migrations outside this staging run.

## 1. Staging Topology

- **API runtime**: Node.js 20+ running `apps/api/src/server.ts` (`npm run start -w @skillflex/api`) inside `Dockerfile.api` as a non-root user (`node`).
- **Database**: External managed PostgreSQL (e.g. Supabase session-mode pooler on port `5432`, or Neon). Size `connection_limit` against total runtime connections.
- **Redis (optional)**: Private local/containerized Redis with a `maxmemory` cap for disposable rate limits/caching. PostgreSQL remains authoritative; the API must behave identically when Redis is absent or restarted.
- **Ingress**: Outbound **Cloudflare Tunnel** (`cloudflared`) routing a staging hostname (`https://staging.example.in`) to `127.0.0.1:4000`, keeping `/api/*` on the API and serving `apps/web/dist` or static assets without swallowing `/api/*` 404s with SPA HTML.

## 2. Build & Database Rollout Order

1. **Backup check**: Verify provider-managed snapshot or `pg_dump` restore into an isolated database before schema changes.
2. **Database migration (separate step)**:
   - Run `npx prisma db push --skip-generate` (or apply `packages/db/prisma/add-learning-activity.sql` in SQL Editor).
   - Always apply `packages/db/prisma/add-learning-activity.sql` so the partial unique index `learning_activity_sessions_open_lesson_key` and `CHECK` constraints are present.
   - Record the migration filename/checksum and target database identity in release notes.
3. **Immutable build**:
   ```bash
   npm ci
   npm run db:generate
   npm run typecheck
   npm run build -w @skillflex/web
   ```
4. **Start API (feature gated OFF by default)**:
   - Keep `ACTIVITY_TRACKING_ENABLED=false` initially.
   - Set `ACTIVITY_SCHEDULER_ENABLED=true` on **exactly one** API instance. Set `ACTIVITY_SCHEDULER_ENABLED=false` on any secondary replica.
   - Verify `GET /api/health` returns `200 { ok: true, db: "up" }`.
5. **Enable for synthetic pilot cohorts**:
   - Set `ACTIVITY_TRACKING_ENABLED=true` and `ACTIVITY_COHORT_IDS=<synthetic-cohort-id>`.
   - Keep `ACTIVITY_INTERVAL_SECONDS=240` for all staging walkthroughs.

## 3. Environment Settings Checklist

| Variable | Staging Default | Notes |
|---|---|---|
| `NODE_ENV` | `production` | Redacted structured JSON logs |
| `PORT` | `4000` | Bound to `0.0.0.0` inside container; expose only to local/tunnel network |
| `DATABASE_URL` | Managed Postgres URI | TLS required; keep out of Git and build logs |
| `JWT_SECRET` | Random >= 32 chars | Separate signing key from production |
| `CORS_ORIGIN` | `https://staging.example.in` | Exact staging origin |
| `ACTIVITY_TRACKING_ENABLED` | `false` -> `true` | Gate off by default |
| `ACTIVITY_COHORT_IDS` | Synthetic cohort IDs | Comma-separated allowlist; blank = all cohorts |
| `ACTIVITY_SCHEDULER_ENABLED` | `true` (1 instance only) | Set `false` on additional replicas |
| `ACTIVITY_INTERVAL_SECONDS` | `240` | 4-minute window |
| `ACTIVITY_SAMPLE_LATE_TOLERANCE_SECONDS` | `30` | Client capture tolerance |
| `ACTIVITY_RECEIPT_GRACE_SECONDS` | `120` | Delayed delivery cutoff |
| `ACTIVITY_CHECKPOINT_RETENTION_DAYS` | `7` | Raw checkpoints purged after finalization + 7d |
| `ACTIVITY_SUMMARY_RETENTION_DAYS` | `365` | Summaries retained |
| `REDIS_URL` | Optional | Private network only |

## 4. Monitoring & Switched Cloud Safeguards

- **Switched Cloud expiry**: Switched Cloud free/starting instances have a 3-day runtime clock and are deleted 3 days after expiry if unrenewed. Set an external uptime probe (e.g., `/api/health` every 1–5 min) and calendar reminders for VPS renewal.
- **Metrics to watch**:
  - Request rate, p95/p99 latency, 4xx/5xx/429 counts per route.
  - PostgreSQL pool wait time, active connections, and slow queries.
  - Finalization backlog (`learning_activity_sessions` where `state IN ('open','finalizing')` and `finalizeAfter <= now()`).
- **Manual replay**: `GET /api/internal/activity-finalization` with `Authorization: Bearer $CRON_SECRET` safely runs one bounded finalization + purge batch.

## 5. Rollback Procedure

1. Set `ACTIVITY_TRACKING_ENABLED=false` and restart/reload the API. Existing lesson playback, class registration, and external meeting joins continue uninterrupted.
2. Leave committed `learning_activity_sessions` and `activity_checkpoints` intact so pending sessions can still be finalized cleanly.
3. Do not drop additive tables until any pending records are reconciled.
4. Restore previous Cloudflare Tunnel / origin route if the API build itself regressed, then verify `/api/health`, login, lesson playback, and `/api/live/classes/:id/join`.

## 6. Native Android Verification Points (Separate Repository)

The native Android project is not present in this repository. When integrating Android against this API:
- Locate the actual Gradle modules, Compose screens (`LessonDetailScreen`, `LiveClassDetailScreen`), Retrofit/OkHttp client, JWT token storage/refresh, and local retry persistence.
- Reuse the existing API origin (`https://www.skillflex.in/api/` or staging origin) and auth interceptor.
- Bind the 4-minute foreground tracker to screen/player lifecycle (`Lifecycle.Event.ON_RESUME` / `ON_PAUSE`), **never** `WorkManager` periodic work (15-minute minimum).
- Isolate per-account outbox storage and clear on sign-out.
- Keep external meeting app handoff separate from in-app observations.
