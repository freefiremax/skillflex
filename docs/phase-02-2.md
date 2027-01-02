# Phase 02.2 · Scoring, student access and support reliability

Phase 01 remains PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED. This batch uses Codex Cloud and synthetic local fixtures.

## Changes

- **Scoring.** Assignment detail, history, the weekly assignment view, feedback, progress and institutional reports use the highest finalized human evaluation. Evaluation percentages retain the existing mean of normalized rubric criteria. Reports attribute each criterion to the winning evaluation as a whole. Progress averages the winners across assignments. The original wins a tie for deterministic reporting. Assignment history displays both independent scores and the signed change in percentage points. A pending attempt does not change the winner or completion. Compensation eligibility remains per review. Active verified mentors keep pending work after a switch, with historical attribution preserved.
- **P2-07.** Student catalogue, lesson, week, assignment, submission and feedback requests enforce assignment and parent-track publication. A submission checks publication inside its transaction. Unpublished records remain in the database and are visible again to the owner when republished. Student plan generation and history filter unpublished sources. The privacy export retains the student's own data with an unavailable label in place of unpublished assignment titles. Existing mentor ownership and administrator access checks remain in force.
- **P2-08.** Removed the development login panel, fixed password and password output. The optional fixture seeder requires an ephemeral secret and verifies a disposable Unix-socket database before writes. Default setup only installs dependencies, prepares local configuration and generates Prisma. Removed the unguarded force-reset script. Old deployed accounts and historical Git objects require separate authorized review.
- **P2-09.** API framework, unexpected and database errors use safe messages. Validation field messages are static. The client accepts application-marked client errors and uses generic messages for upstream and server failures. Public health returns health state only. Support, server and activity-job logs omit raw exception objects. Known database failures retain safe categories and the retry header.
- **P2-10.** Support confirms a save after the user message commits. If reply generation or persistence fails, the UI reports the saved message and offers a reply retry. Failed storage keeps the draft available. The browser reuses the request UUID after a failed or ambiguous send. The database scopes idempotency to user and sender. A per-user transaction lock serializes admission and rate checks. Concurrent reply retries can call the engine twice, with only one reply persisted. Older clients may omit the UUID and receive a separate message for each new request.

Apply add-support-idempotency.sql after add-support-messages.sql as a reviewed local migration. It adds a nullable UUID and unique index. Existing rows and ownership remain intact. Keep runtime column grants narrow. Hosted migration and verification remain deferred.

## Verification

The local runner uses private PostgreSQL 17.12, the restricted fixture role and synthetic accounts. Run from the project root.

```bash
npm run db:generate
node tests/local-regression.mjs /tmp/p21/node_modules/@embedded-postgres/linux-x64/native/bin
npm run build
npm audit --omit=dev --json
npm audit --json
git diff --check
```

The build runs all four TypeScript workspaces. The regression additions exercise score selection and pending exclusion, published and stale assignment access, credential removal, support ownership and retries, persistence failure and safe framework, database and unexpected errors. Existing API cases now also assert scoring consistency across assignment detail, weekly status, feedback, progress and college reports.

## Results · 2027-01-01 UTC

- **59/59** PostgreSQL 17.12 automated cases passed, including the existing 54. Main 36, restricted role 1, legacy migration 1, authentication and audit 21. No skips, failures or cancellations. The credential test and web build also passed after removal of the prefilled demo college code.
- Four workspace TypeScript checks and the production build passed. Existing nonblocking Vite annotation and bundle-size warnings remain. Production and full npm audits each returned zero findings. A targeted scan covered repository source and configuration plus API and web build outputs for the previous demo password and recognized credential patterns.
- Chromium 156 passed on 390×850 and 1366×850 viewports. Simulated camera input and local synthetic accounts produced independently playable recordings and human-interface feedback. Mobile retained 80% after 40% then 80%. Desktop retained 100% after 100% then 60%. Both showed the correct change and the best-attempt average. Both also passed storage failure, retry, saved-without-reply, reply retry and reload. Local provider responses were simulated. Actual PostgreSQL persistence was verified. Separate intentional identical sends created distinct turns.
- Updated AGENTS.md with permanent token efficiency and native execution policies. The native model catalog and an actual Sol Medium browser worker verified that per-worker model and reasoning overrides are available. Astra Medium coordination and Astra High escalation are preferences where selectable. The active Cloud coordinator could not be changed from the repository or a worker tool.

The cumulative recovery kit replays the sanitized patch against the original 26a7135 baseline and verifies all resulting paths, bytes and Git modes in a fresh local checkout. Keep the hosted checklist open, including migration and historical demo access review. P2-11 through P2-17 are the remaining Phase 02 items. Stop for review before Phase 02.3.
