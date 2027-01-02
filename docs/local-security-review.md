# Codex Cloud local security review · 2026-12-31

**Phase 01 PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED.** Codex Cloud only. Antigravity and GitHub Actions execution plans canceled. Original handoff and recovery ZIP checksums passed. No change to archived copies. No hosted or production checks, deployment, commit or Phase 02 code changes.

## Dependency change

Fresh npm audit reproduced three high affected packages. npm view confirmed the latest Wrangler 4.177.0 depends on Miniflare 5.20261217.1 which pins ws 8.23.1. All three are development-only. Four ws availability advisories cover retained buffers (GHSA-rx28-c24h-x234), frame handling exceptions (GHSA-w7p6-25gg-jppr), decompression after limits (GHSA-8862-65x6-997w) and event loop blocking (GHSA-25qv-j4h4-x525). The first two exclude 8.23.2 and above and the latter two exclude 8.23.4 and above.

Applied only a Miniflare-scoped ws 8.23.4 override in package.json. Only the ws version, registry URL and integrity changed in package-lock.json. No forced fix or major upgrade. Revisit the override when Miniflare updates its pin. Keep dev servers private. Zero known audit findings does not establish absolute security.

## Reproduction and evidence

Ran npm view for wrangler, miniflare and ws, npm audit --json, npm pkg set overrides.miniflare.ws=8.23.4, npm install --package-lock-only --ignore-scripts --no-audit --no-fund, npm ci --no-fund --no-audit and npm ls ws. The installed dependency tree showed ws 8.23.4 overridden.

| Local check | Observed result |
|---|---|
| npm audit --omit=dev --json and npm audit --json | Both exit 0 with zero findings |
| npm run db:generate then npm run typecheck | All four workspaces passed. An earlier typecheck immediately after clean install failed with missing generated Prisma types. Explicit generation resolved it. |
| npm run build | Production bundles passed. Rollup annotation and chunk-size warnings remain. |
| node /workspace/SkillFlex-Antigravity/tools/local-regression.mjs /tmp/checks/node_modules/@embedded-postgres/linux-x64/native/bin | Ran the preserved local helper directly inside Codex Cloud. Isolated PostgreSQL 19 socket, synthetic fixtures. Business 1, legacy migration 1, activity/security/edge 30, sessions/audit 21. Total 53 passed, 0 failed, skipped, canceled or todo. Cluster removed. |
| Local tooling smoke | A temporary echo Worker using wrangler dev index.js --local --port 18741 --ip 127.0.0.1 --compatibility-date 2025-01-01 returned the exact WebSocket payload. Direct Miniflare harness options and an unsupported Wrangler offline flag failed before the working CLI run. No hosted Worker. |
| Playwright with Chromium | Local built static web app at 390 and 1366 px. Sign-in and create-account screen toggle passed at both widths. No demo panel or shared demo literal in web build. No hosted login or protected browser journey tested. |

The [Phase 02 checklist](phase-02-checklist.md) distinguishes source findings and prior Step 9 diagnostics. The [hosted backlog](hosted-verification-backlog.md) remains mandatory. The next task is local regression coverage for one resubmission and a second human review. Confirm the eligibility timing before implementing the state machine.
