# SkillFlex Phase 01 · Step 11 preflight

**PARTIAL · configuration proposal only.** Git publication was authorized separately. No provider resources, deployments, payments, hosted tests or production access. Do not use the live project named skillflex-staging or the unrelated kachra project. Synthetic identities and generated media only.

## Recovery and evidence

Reviewed project memory, phase-01-security.md, earlier recovery and kachra notes, Steps 6–10 reports and the business and audit matrices. Prior local evidence covers 53 passing tests, Chromium, type checks, build and dependency audits. No reruns. The Step 6 transaction and local template restores cannot establish hosted recovery.

Verified SkillFlex-Phase-01-cumulative.patch (SHA-256 b474056616a24ee94b568e35ec4eb1b0158e8fcf59c117d61fa72f8bf156bdd1) with Git read-tree on 26a713578c12f9b8df8d2372624af7989b90f674 in a disposable index, cached apply check and application. Result 9e818013712aa6f577bbd371f1c34de80d6f0710 matched the staged tree committed as 460b6e4 and confirmed on phase-01-staging-security. The recovery patch ends at Step 10. These documents are a separate change.

## Compatibility review

| Candidate | Findings from source | Decision and proof still needed |
|---|---|---|
| Vercel Node + static Vite | vercel.json rewrites nested API routes through api/server.mjs. apps/api/src/vercel.ts restores the path and dispatches into Fastify without listen. Prisma 6 uses the standard client. Function configured for 30 s. | Preferred if plan allows use. Protect two independent previews. Check native engine packaging, cold starts, reserved __path collisions, deep links, duration and HTTPS ingress. Direct browser uploads avoid function payload limits. |
| Workers + static assets | wrangler.toml targets existing names. cloudflare.ts loads bindings before app import, nodejs_compat, Fastify inject, 1 MiB API body cap, SPA assets and scheduled media purge. packages/db/src/index.ts selects PrismaPg with pg.Pool. | Alternative only. Default Prisma generator, edge engine packaging, Node shims, TLS, isolate socket reuse across requests, CPU and pool ceilings require real proof. A bundle alone cannot establish this. Prisma connection_limit does not cap pg.Pool. Require separate reviewed config, names, bindings and routes. |
| Cloudflare Pages | apps/web/dist can serve static files. Browser calls relative /api. No Pages Functions bridge configured. | Static only. Separate hosting would require approved same-origin API forwarding and proxy validation. Avoid additional ingress. |
| Supabase PostgreSQL | Interactive transactions, transaction-local audit context, pgcrypto in extensions, partial indexes, private definer functions and triggers. Shared auth_limits explicitly in public. | New project. Session pool 5432, verified TLS and one Prisma connection per function instance to start. Budget peak instances × connections plus operators and recovery below both pool and DB limits. Test bursts and queueing. Avoid transaction pool 6543 pending independent compatibility review. |
| R2 Standard | lib/media.ts implements S3-compatible signing with bucket-specific credentials. | Prefer a private, isolated bucket. Verify CORS, range reads, expiry, deletion and recovery. |
| Supabase Storage | Same module uses signed upload and playback with a service role key. | Alternative if R2 billing is unacceptable. Service key can bypass RLS and expands compromise impact. Prefer its own empty storage-only project with no business tables. Check file size and free project availability. |

PeerJS in LiveMediaStage.tsx uses default external signaling, predictable host IDs and public Google/Cloudflare STUN. Media is peer-to-peer. Neither API adapter hosts a signaling socket. No configured TURN relay or demonstrated binding between peer identity and authorized class membership. Require owner acceptance of external metadata processing, synthetic display names, device permissions, two networks and unauthorized peer tests. Restrictive NAT may fail. Hold live classes if isolation or connectivity fails. A private signal server or TURN requires separate approval.

Node server.ts starts timers. Both hosted configurations schedule media at 03:00 UTC, neither schedules the full activity job. Live route finalization is opportunistic. Vercel Cron targets production deployments within a project, so previews require separately authorized calls to both internal routes. Use a single controlled operator runner during a bounded rehearsal. Do not enable another scheduler. Check the 200-item media batch, timeouts, retries, backlog and checkpoint cleanup.

## Decisions awaiting owner approval

| Decision | Recommended starting point and rationale |
|---|---|
| Hosting and ingress | Dedicated Vercel protected previews in a region close to Postgres, same-origin frontend and API to preserve routes. Confirm eligibility and access protection first. |
| Database and access | New Supabase project, named migration and mentor operators, independent reviewer, restricted runtime. Review hosted business grants before provisioning traffic. |
| Media | R2 for bucket-scoped permissions. Approve billing exposure separately or choose the Storage alternative. |
| Audit | Propose 30 days for synthetic evidence pending privacy review, legal holds and deletion policy. Separate reviewer and daily signed digest stored off-platform under independent custody to detect edits after export. No automated audit purge or external integrity mechanism exists. |
| Recovery | Encrypted daily and pre-change DB and object exports, seven daily sets and pre-change copy through acceptance subject to approved deletion limits. Target ≤24 h data loss and ≤4 h restore, measure in rehearsal. |
| Jobs and external dependencies | Named runner for both jobs, approved test window and PeerJS/STUN decision. No third-party AI keys. |
| Cost | No paid resources approved. Confirm quotas, permitted use, region, billing alerts and hard stops. Pause if payment method, upgrade, additional seats or metered exposure is required. |

**Next gate** — Approve choices and expenditure ceiling first. Separately authorize creation, then read-only identity and TLS checks. Require explicit approval for migrations, deployments, recovery drills and job execution. No business grant script is approved for hosting. Preserve Phase 02 diagnostics of multiple replacements and old feedback blocking reassessment. No change to human evaluation, compensation, pricing or switching.

[Setup](SkillFlex-Staging-Setup-Guide.md) · [Variables](SkillFlex-Staging-Environment-Variables.md) · [Checklist](SkillFlex-Hosted-Security-Checklist.md)
