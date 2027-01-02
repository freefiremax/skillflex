# Phase 03.1 · Student and mentor lifecycle

Phase 02 accepted as COMPLETE — LOCAL VERIFIED. This checkpoint uses synthetic accounts and local infrastructure only.

## Findings and changes

- Incomplete rubric submissions previously returned 201. The feedback API now requires every configured criterion and the shared contract checks the length of trimmed written feedback. Rejected reviews leave the attempt pending without feedback, resubmission access or evaluation credit. No changes to scoring, compensation or historical rows.
- Concurrent reads of a new weekly plan previously produced a 500. Plan generation and checkbox edits now share a transaction-scoped PostgreSQL lock per student. Malformed checkbox values fail validation. Edits to a superseded version return 409 and the browser refreshes the plan even if a write response fails.
- A second evaluation previously reset retained tasks. The new version carries completed tasks forward by the existing normalized title within the same week. It retains the latest mentor source and preserves older versions. Progress uses the latest check state per weekly task, so undoing a check works and the same task counts once. The existing five-item display limit still applies.
- Chromium reproduced a cached empty mentor queue after submission at both widths. Workflow queries now revalidate on navigation and tab focus and discard inactive snapshots. This does not implement server push.

Changed API modules under `apps/api/src/modules` include `feedback/routes.ts`, `plans/{routes,service}.ts` and `progress/service.ts`. Other changes are in `packages/shared/src/contracts/index.ts`, `apps/web/src/main.tsx`, `apps/web/src/features/plans/PlanPage.tsx`, `tests/security.test.mjs` and `tests/local-regression.mjs`. No schema or privilege changes.

## Verification

- Reused the completed targeted run of the security suite on isolated PostgreSQL 17.12. All 30 passed after the fixes. New assertions exercise simultaneous reads and checkbox writes, invalid edits, ownership, review completeness, stale versions, carry-forward, undo and single progress credit.
- Reused [language switching and fallback evidence](phase-02-4.md) and [mentor switching browser checks](phase-02-3.md). The API lifecycle exercises pending reassignment, restricted former-mentor playback and preserved attribution across both attempts.
- `node tests/local-regression.mjs /tmp/p21/node_modules/@embedded-postgres/linux-x64/native/bin` passed 67/67 with zero skips. This includes the 30 targeted tests. Restricted business 1, migration 1, main 44 and auth/session/audit 21. Temporary cluster removed.
- `npm run build` passed all four TypeScript workspaces and both production builds. Existing Vite bundle and annotation warnings remain. `npm audit --omit=dev` and `npm audit` reported zero findings.
- `node /tmp/p31-browser/harness.mjs /tmp/p21/node_modules/@embedded-postgres/linux-x64/native/bin` ran Chromium 156 with simulated capture devices and an induced upload failure. The local API, PostgreSQL, uploads and playback were real. Both 390×850 and 1366×850 flows recovered the retained preview, committed one original, accepted two mentor-role evaluations and preserved both recordings, feedback, one assignment completion and one checked weekly task. Mobile improved from 40 to 80. Desktop declined from 100 to 60 and retained 100. Queue and student views refreshed through in-app navigation without reloading either document. Browser cluster removed. Sanitized evidence is in the Cloud workspace under SkillFlex-Phase-03-1-evidence.

## Remaining gates

Phase 01 remains PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED. Preserve the hosted backlog, legacy reconciliation and Phase 05 support dispatch risk. No hosted infrastructure was exercised. Await approval for 03.2. Defer cumulative packaging until Phase 03 completion.
