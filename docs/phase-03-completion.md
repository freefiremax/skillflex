# Phase 03 · Integrated local verification

[03.1 student and mentor](phase-03-1.md) and [03.2 administration](phase-03-2.md) accepted. See the [checklist](phase-03-checklist.md) and [hosted release gate](hosted-verification-backlog.md).

## 03.3 changes

- API registration in apps/api/src/app.ts and modules/live/peer.ts now requires a live in-app class, current session, owning verified mentor or eligible registered student. Each side challenges the other before media exchange. The server authenticates responses for the opposite role, class, start time, random student peer ID and fresh nonce. No account token goes to PeerJS. Peer display names remain untrusted labels.
- LiveMediaStage.tsx rejects unsolicited calls, reuses placeholder tracks, releases capture and connections on exit and rechecks access every 20 seconds with a request timeout in lib/api.ts. MentorLivePage.tsx waits for start success. LiveClassPage.tsx scopes join state to the class and supports retrying playback with a fresh access check.
- API modules/live/{routes,service}.ts serialize contested seats, transitions, attendance decisions and watch progress. Conflicting legacy student memberships confer no institution-specific access. Open classes remain cross-college. External meeting opens remain distinct from in-app activity.
- API modules/activity/service.ts and jobs/activity-finalization.ts recheck access and tracking eligibility and cover abandoned or cancelled rooms. Existing four-minute rules and feature defaults are preserved.
- API lib/media.ts rejects and cleans up empty local uploads and records bytes written. modules/media/routes.ts rejects malformed empty range requests. tests/live-peer.mjs exercises invalid proofs, role restrictions, termination, failed upload followed by fresh reservation, scoped publication, range reads and withdrawal. See tests/security.test.mjs and tests/local-regression.mjs for integration coverage.

## Release limits

No hosted access, deployment, new provider, schema change or attendance rollout. Browser-side revalidation is periodic and cannot guarantee immediate disconnection of modified clients. PeerJS discovery and signaling remain external trust dependencies outside the local harness. Verify authenticated signaling, host-ID contention, network interruptions, TURN availability, background tabs, real device permissions and revocation before release. Existing signed capabilities can remain valid until expiry. Hosted storage, retention and recovery still need verification.

Keep legacy membership, historical submission and account reconciliation open. Preserve Phase 05 duplicate support-provider call risk. Phase 01 remains PARTIAL — LOCAL VERIFIED, HOSTED VERIFICATION DEFERRED.

## Final checks

- Local PostgreSQL 17.12 passed 76/76 with no skips. Restricted business 1, legacy migration 1, main 53 and sessions/audit 21. Used tests/local-regression.mjs with a temporary failure-only diagnostic wrapper and the installed embedded PostgreSQL binaries. Two new test fixtures initially lacked the required language. Both now specify English. No database schema or feature flag changes. Private test cluster removed.
- The suite includes simultaneous last-seat requests, duplicate registration, joining and ending, access after termination, four-minute checkpoints, stale scope, disabled and cohort-restricted tracking, duplicate samples, mentor review retries and cancellation recovery. Enabled behavior uses existing isolated test settings only. See the accepted 03.1 capture retry and private playback results and 03.2 cross-role results above.
- Reused the completed production build including workspace TypeScript checks and both dependency audits from this checkpoint. Commands were npm run build, npm audit --omit=dev and npm audit. Both audits reported zero findings. Existing bundler warnings remain. The later edits supplied language values in test fixtures only.
- Chromium 156 ran both role pairings at 390 and 1366 pixels with synthetic capture and an isolated PostgreSQL backend. Direct UDP was unavailable under managed browser policy. The temporary /tmp/p33-browser/run.mjs harness substituted local signaling and TURN over TCP. Native WebRTC exchanged offers, answers and ICE, received audio RTP and decoded remote video on both sides. Chromium's energy metric stayed zero, so an independent Web Audio analyser sampled the incoming receiver tracks. All four PCM peaks exceeded 0.44. No physical microphone or speaker was tested.
- A mobile card click timed out once. The final run used keyboard activation of the lecture link. Both layouts fit, camera denial and retry worked, and an explicit learner exit and rejoin produced fresh frames without duplicate tiles. Ending both rooms released connections and capture tracks. No signaling clients remained. Activity session creation returned 403 as expected with tracking disabled. The temporary cluster was removed. Automatic recovery across a real network outage remains unverified.

## Recovery and next action

Phase 03 complete for local scope. The SkillFlex-Phase-03.zip checkpoint includes a templated cumulative patch against 26a7135, inventory, offline restore tool, browser evidence and regression results. Verify the separate SHA-256 file and follow README.md in a new directory. Restoration checks the Git tree, modes and every file digest. Previous backups remain separate. Await owner review before Phase 04.
