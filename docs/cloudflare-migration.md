# Cloudflare Deployment & Migration Guide

The repository includes both Vercel and Cloudflare configurations. Confirm the approved target before changing bindings or deploying. The default Wrangler configuration names the main Worker and bucket. Use a separate staging Worker, database, keys and private bucket. Never run the deployment commands below as a build test.

---

## Architecture

- **Frontend (SPA)**: React 18 + Vite 6 built to `apps/web/dist`.
  - Hosted globally on Cloudflare edge CDN.
  - SPA fallback is configured in [wrangler.toml](../wrangler.toml).
- **Backend (API)**: Fastify 5 + Prisma 6 running in Cloudflare Workers via [`apps/api/src/cloudflare.ts`](../apps/api/src/cloudflare.ts).
  - Uses Cloudflare `nodejs_compat` runtime.
  - Prisma connects to Postgres (Supabase) via `@prisma/adapter-pg` over Cloudflare TCP sockets (`cloudflare:sockets`).
  - Scheduled retention sweep runs natively via Cloudflare Cron Triggers (`0 3 * * *`), replacing Vercel Crons.

---

## 1. Prerequisites

1. Use Node 24 or Node 22.19+ with the locked Wrangler version installed by `npm ci`.
2. Log in to your Cloudflare account:
   ```bash
   npx wrangler login
   ```

---

## 2. Configure Cloudflare Secrets & Environment Variables

Configure `CORS_ORIGIN` with the exact HTTPS app origin and set `R2_BUCKET` to the isolated private bucket. Do this on the selected Worker. Keep `R2_PUBLIC_BASE_URL` unset. Cloudflare keeps sensitive credentials separate from public code. Run the following commands to set each secret in your Cloudflare Worker:

```bash
# 1. Postgres Connection string (Supabase session pooler on port 5432)
npx wrangler secret put DATABASE_URL

# 2. JWT secret (at least 32 random characters)
npx wrangler secret put JWT_SECRET

# 3. Private R2 bucket
npx wrangler secret put R2_ACCOUNT_ID
npx wrangler secret put R2_ACCESS_KEY_ID
npx wrangler secret put R2_SECRET_ACCESS_KEY

# 4. Optional: Shared secret for internal retention API
npx wrangler secret put CRON_SECRET

# 5. Optional: Groq / OpenAI LLM API key for AI support bot
npx wrangler secret put SUPPORT_LLM_API_KEY
```

> [wrangler.toml](../wrangler.toml) selects R2. Review the [security rollout checks](phase-01-security.md) before deployment.

---

## 3. Build & Deploy

To build the database client, compile the web assets, and deploy to Cloudflare:

```bash
npm run deploy:cloudflare
```

This runs:
1. `npm run db:generate` (Prisma client generation)
2. `npm run build -w @skillflex/web` (Vite SPA production build)
3. `wrangler deploy` (bundles the Cloudflare Worker and uploads static assets)

---

## 4. Local Testing with Cloudflare Workers

To preview the application locally using Cloudflare's local runtime simulator:

```bash
npm run dev:cloudflare
```

---

## 5. Alternative: Cloudflare Pages Git Integration

If you connect your GitHub repository directly to Cloudflare Pages / Workers in the Cloudflare Dashboard:

- **Build command**: `npm run cloudflare-build`
- **Build output directory**: `apps/web/dist`
- **Root directory**: `/` (repo root)
- A static Pages build alone does not run the API or cron. Route `/api/*` to the configured Worker. Scope secrets to that backend. For private Supabase storage, replace the R2 settings with `MEDIA_PROVIDER=supabase`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `SUPABASE_STORAGE_BUCKET`. Verify the configured provider before cutover.
