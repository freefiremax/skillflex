# SkillFlex Phase 02 completion · Local verification

Phase 02.4 accepted. P2-01 through P2-17 passed local acceptance. Phase 01 remains PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED. No production access, hosted migrations, deployments or Git publication. Phase 03 has not started.

## Pricing decision and migration

The institutional standard is **₹4,000 per student per semester** (400,000 paise). Students pay nothing directly. One eligible resubmission and mentor switching are included. No tax, discount, payment or mentor-rate logic changed.

- `packages/shared/src/pricing.ts` exports the standard terms and formatter via `index.ts`. The synthetic seed uses this price. The database default mirrors it, tested against actual restricted provisioning. Prisma uses a database-generated default so the runtime needs no price write grants.
- `packages/db/prisma/set-semester-price.sql` changes only the default for omitted values on future inserts. No historical price, null, status or date was rewritten. Run transactionally after the Phase 02 attempts and support scripts using the migration role, only after separate staging approval. Schedule for a short table lock. Record the prior default and restore that expression if reversing, or drop the default if previously absent. Never backfill or reverse existing amounts automatically.
- `apps/api/src/modules/orgs/routes.ts` separates current standard terms from the institution's recorded amount or null. The college admin seat card in `apps/web/src/features/admin/AdminPage.tsx` labels the standard price without asserting a historical contract period or an amount due. Updated the schema, seed, PROJECT_OVERVIEW.md, OVERALL_PROJECT_DETAILS.md and docs/data-model.md.

## Acceptance evidence

| Issues | Verified behavior |
| --- | --- |
| P2-01–02 | Only two attempts. Human feedback unlocks attempt two. Pending work reaches the currently assigned verified mentor. |
| P2-03–04 | Original and resubmission recordings, reviewer identity and feedback remain distinct. One equal eligibility unit per review. Duplicate finalization rejected. |
| P2-05–06 | Highest finalized evaluation, one completion and correct reporting. Legacy migration and replay checked. Earlier independent attempt recovery evidence retained. |
| P2-07–09 | Publication boundaries, credential removal, safe failures and access checks. |
| P2-10 | Support persistence and retry deduplication. Concurrent provider dispatch remains a Phase 05 risk. |
| P2-11 and P2-14 | Competing allocations, rollback, cross-college switching, automatic matching exemption and seven-day eligibility. |
| P2-12–13 | English, Hindi and Marathi navigation, honest recording selection and missing metadata. |
| P2-15–16 | No unresolved required tokens. Single named keyboard and touch control. |
| P2-17 | Repeatable default migration preserves synthetic legacy and null rows. Restricted price writes denied. New trial price, historical API separation and unchanged subscription rows across resubmission and switching verified. |

## Commands and results

- Focused pricing run passed 2/2 including fixture setup. `node tests/local-regression.mjs /tmp/p21/node_modules/@embedded-postgres/linux-x64/native/bin` passed **65/65** on isolated PostgreSQL 17.12. Restricted 1, legacy 1, main 42, session/audit 21. Zero skips. Changes in tests/local-regression.mjs, business-boundaries.test.mjs and security.test.mjs. Substitute the local PostgreSQL 17 bin path when rerunning. Private clusters removed.
- `npm run build` passed all four TypeScript workspaces and production builds. Existing Zod annotation and large chunk warnings remain. `npm audit --omit=dev` and `npm audit` each reported zero vulnerabilities.
- Fresh local Chromium via `node /tmp/p25-browser/run.mjs /tmp/p21/node_modules/@embedded-postgres/linux-x64/native/bin` verified trial status, price, included services and page width at 390×850 and 1366×850. Earlier synthetic browser evidence reused for [attempts](phase-02-1.md), [scores and support](phase-02-2.md), [switching](phase-02-3.md) and [lessons](phase-02-4.md). Prior simulated cameras and provider failures remain simulations.
- Recovery checkpoint `SkillFlex-Phase-02-5.zip` contains the cumulative templated patch from `26a7135`, restore helper, inventory and sanitized evidence. Verify the SHA-256 manifest, then use the helper in a fresh sibling checkout. The inventory records the target tree, file hashes and modes. Previous packages remain separate.

## Remaining gates

The [hosted backlog](hosted-verification-backlog.md) is mandatory before release. Reconcile historical financial terms and ambiguous overwritten attempts with authorized records. Keep concurrent support provider calls on the Phase 05 reliability and cost backlog. Wait for owner direction before Phase 03.
