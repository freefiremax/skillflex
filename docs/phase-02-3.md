# Phase 02.3 · Mentor allocation and switching

Phase 02.2 accepted. Scope limited to P2-11 and P2-14. Codex Cloud, synthetic local data only.

## Changes

- `apps/api/src/modules/mentorship/{service,routes}.ts` uses a PostgreSQL transaction advisory lock per student, then a row lock on one destination mentor. At Read Committed, a separate query after the lock sees committed seat changes. Automatic ranking stays language-first across institutions and retries another candidate if needed. Manual changes close the old assignment, open the new one and write history atomically. Capacity edits take the same mentor lock and reject limits below active enrollment. No migration or permission expansion. All future writers must follow this protocol. Direct SQL outside the API is not covered.
- `GET /mentorship/me` returns `canSwitch`, `serverTime` and nullable `nextSwitchAt`, even without a visible mentor. Automatic assignment is exempt. The next choice is permitted exactly 168 hours after the last voluntary change. Capacity, verification, active mentor role and acceptance are rechecked on submission. A successful switch transfers pending reviews. Existing feedback, attribution and equal eligibility units stay with their evaluators.
- `apps/web/src/features/mentorship/{useMyMentor.ts,MentorPage.tsx,BrowseMentorsPage.tsx}`, `features/home/HomePage.tsx`, `features/auth/AuthPage.tsx` and `lib/i18n.ts` under the web source tree show free switching, eligibility and local expiry. The client rechecks on focus, cooldown expiry and switch responses. Current and full targets are disabled. Paused and unverified targets are omitted. English, Hindi and Marathi home copy updated.
- `tests/security.test.mjs` and `tests/local-regression.mjs` cover the new policy and preserve prior checks.

## Follow-up

- Phase 05 reliability and cost risk. Concurrent retries of one support message can invoke the provider more than once even though only one reply persists. Coordinate provider dispatch per owner and request ID, handle interrupted requests, and test concurrent retries, provider call count and single persisted reply before enabling paid usage.
- Keep the [hosted gate](hosted-verification-backlog.md) deferred. Phase 01 remains PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED. Stop before Phase 02.4 and await scope approval. Defer recovery packaging until Phase 02.5.

## Verification

- Focused private PostgreSQL run via temporary `node /tmp/p23-target.mjs /tmp/p21/node_modules/@embedded-postgres/linux-x64/native/bin` passed 5/5 after correcting the injected database failure expectation to the existing sanitized 503. Forced history failure left the prior assignment and history intact.
- `node tests/local-regression.mjs /tmp/p21/node_modules/@embedded-postgres/linux-x64/native/bin` on PostgreSQL 17.12 passed 62/62, zero skips (1 restricted business, 1 legacy, 39 main, 21 sessions and audit). Includes initial, manual and mixed last-seat races, simultaneous choices by one student, duplicate automatic assignment, capacity reduction, paused and revoked mentor visibility, authorization, 1 ms before and exactly at expiry, pending queue transfer and historical credit. Temporary clusters removed.
- Chromium 156 with local Vite, Fastify and PostgreSQL passed four scenarios each at 390×850 and 1366×850. Verified initial eligibility and target controls, stale last-seat rejection (409), successful choice with seven-day history timestamp, stale tab rejection (429) with refreshed disabled controls and no extra history. No horizontal overflow. Screenshots and results retained in the Cloud workspace under `SkillFlex-Phase-02-3-browser`.
- `npm run build` passed including four workspace TypeScript checks after aligning the transaction type with the extended Prisma client. Existing Vite bundle warnings remain. `npm audit --omit=dev` and `npm audit` reported zero vulnerabilities. No hosted tests or deployment.
