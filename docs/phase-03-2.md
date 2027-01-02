# Phase 03.2 · College and platform workflows

Phase 03.1 accepted. Local synthetic verification only. No migration, hosted changes or new management screens.

## Changes and evidence

- Platform provisioning now uses the same college code rules as enrollment. Concurrent duplicate college creation returns one trial and a conflict. Duplicate cohort names return 409. Racing student registrations persisted one enrollment, consent and eligible mentor.
- College identity comes from administrator membership. Two administrators tried foreign organization selectors. Reports, cohorts, seats and rosters stayed scoped. Removing membership invalidated the old session and denied fresh administrative access. Restoration and audit history were checked.
- Student membership governs peer and roster visibility even without a cohort. Foreign cohort names are withheld. Conflicting student memberships exclude the student from institutional lists and reports until reconciled. Seat counts still reflect membership rows. Review inconsistent legacy memberships before comparing seats with visible students.
- Reports exclude drafts, count originals once and separate rubric scales while preserving highest finalized scores. Administrator queries refresh on return. Platform health distinguishes verified, unverified and inactive mentors. Only verified active mentors contribute to available staffing metrics.
- Trusted operators retain approval and revocation with audit reasons. Verified cross-college mentoring remains available. Prior mentor playback denial and session revocation ran in regression. Management tools and any new institution selection policy remain Phase 04 work.

## Files

- packages/shared/src/contracts/index.ts
- apps/api/src/modules/{auth/routes,orgs/enrollment,orgs/routes,mentorship/health,mentorship/routes,progress/routes}.ts
- apps/web/src/{main.tsx,features/admin/AdminPage.tsx,features/mentor-console/MentorQueuePage.tsx,styles/global.css}
- tests/{security.test,local-regression}.mjs and project memory, checklist and hosted backlog

## Local verification

- Targeted security suite passed 34/34 before final enrollment coverage. The broader run includes those tests.
- `node tests/local-regression.mjs <local-pg17-bin>` passed 72/72 on PostgreSQL 17.12 with no skips (restricted 1, legacy 1, main 49, sessions 21).
- `npm run typecheck`, `npm run build`, `npm audit --omit=dev` and `npm audit` passed. Zero reported vulnerabilities. Existing bundle size and annotation warnings remain.
- Chromium via the temporary local Playwright harness at 390 and 1366 px verified same-tab switches between Elm (1/7 seats, 4/5), Oak (2/13, 2/5) and platform accounts. Verified mentor load was 2/10. Both sizes passed role denials and pending/inactive login rejection. Student desktop main content measured 2 px wider internally without document overflow.
- A populated mentor queue overflowed at 390 px. Stacked the review grid on mobile and allowed roster wrapping. Rechecked the populated queue, roster, administrator denials and logout at both widths with no overflow. Final `npm run build -w @skillflex/web` and `git diff --check` passed. Temporary local databases removed.

Await approval for [03.3](phase-03-checklist.md). Defer the cumulative package until Phase 03 completion. Preserve the [hosted verification gate](hosted-verification-backlog.md) and Phase 05 duplicate support-provider call risk.
