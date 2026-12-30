# Hosted security acceptance checklist

**All checks pending.** Only execute after the corresponding approval in [Setup](SkillFlex-Staging-Setup-Guide.md). Use synthetic data on the new isolated project. Stop on unexpected identity, exposure, cost, real data or missing recovery. For each item retain UTC time, revision, deployment label, operator, expected and actual outcome, sanitized evidence reference and PASS, FAIL, BLOCKED or SKIPPED. Never retain raw tokens, query parameters, secrets, recordings or identity data in reports.

## Before writes

- [ ] DB1 Verify project reference, host, org, region, no production traffic, linked services, credentials, jobs or unrelated application tables. Check separate restore destination and backups.
- [ ] DB2 Confirm TLS and hostname validation from actual drivers, reject wrong CA and host. Verify pool backend encryption, session identity, transaction-local context reset, redaction and connection budget.
- [ ] DB3 Export encrypted baseline off-site and restore independently. Verify completeness and elapsed time. Record approved role, RLS and migration plans.

## After migration approval

- [ ] DB4 Compare schema and row counts after each script. Verify partial indexes, counter expiry index, private schemas, eight audit triggers, fixed definer search paths, extension location, rollback and replay in a disposable clone.
- [ ] DB5 Test effective privileges as runtime, anon, authenticated, operator and reader. Deny unauthorized rows, password hashes, privilege changes, mentor verification, direct session reads, owner assumption, DDL, truncate and direct audit access. Verify counter operations and business queries. Record where tenant scope depends on Fastify. Fail on unexpected cross-tenant access.
- [ ] DB6 Restore populated database and objects independently. Compare audit IDs, roles, policies, constraints and media digests. Test recovery without involving source jobs. Record measured recovery point and time.

## After protected deployment approval

- [ ] APP1 Run production build from approved revision, check generated client, function boot, /api/health, nested routes, query handling, SPA reload and protection of all aliases. Verify no privileged environment data in client assets. Test browser login, reload and logout.
- [ ] AUTH1 Reject public platform and college administrators, forged role fields, profile escalation, unauthorized institution access and self-approval. Verify legitimate scoped college roster/cohort operations. Use two synthetic institutions.
- [ ] AUTH2 Register pending mentor. Deny assignment, evaluation and private recordings. Verify named operator approval, revocation and reapproval with reason. Require a fresh sign-in. Reject missing reason and unauthorized decisions.
- [ ] AUTH3 Log in on A, use token on B, log out on A and replay on B and a replacement instance. Expect 401 while independent sign-in survives single logout. Repeat account deactivation, role, password, membership and verification changes and restoration. Old tokens stay invalid. Test invalid, modified and expired JWTs. Verify server state separately from browser token removal.
- [ ] AUTH4 Alternate bounded login and registration requests across A/B. Confirm shared counters, 429, Retry-After, expiry without extension and recovery. Check concurrent reservations, separate IPs, campus NAT and fail-closed behavior on a disposable fault target.
- [ ] AUTH5 Verify trusted ingress overwrites x-vercel-forwarded-for and ignores spoofed forwarding chains, invalid IPs and alternate routes. Fastify trustProxy stays false. For Workers alternative verify CF-Connecting-IP and Worker subrequest fallback. Reject foreign origins in browser CORS tests and enforce auth independently on direct API calls.
- [ ] APP2 Exercise student consent, enrollment, upload, progress and feedback. Verify active approved cross-college mentor access and human-only evaluation. Deny unrelated mentor, other college admin and unassigned administrator playback. Preserve seven-day switching. Record repeat replacements and blocked reevaluation as existing Phase 02 diagnostics.
- [ ] APP3 With approved external signaling, test two browsers across networks, microphone denial, reconnection and unauthorized peer joins. Verify class membership, four-minute attendance, grace period, finalization and checkpoint cleanup. Report TURN or signaling limitations.

## Media and scheduled operations

- [ ] MED1 Confirm private bucket and restricted token scope, deny unsigned GET, PUT and listing. Verify authorized signed upload, authenticated completion, playback, seeking and disallowed browser origin. Reject forged keys and untrusted webhook calls. No webhook consumer is required.
- [ ] MED2 Switch mentor. Deny new links to former mentor immediately. Confirm new mentor access. Check previously issued URLs independently until expiry, then fresh uncached GET and Range requests must fail. Submission cap 300 seconds, published content cap 3600 seconds, both limited by retention. Verify upload expiry separately.
- [ ] MED3 Exercise retention before and after cutoff. Verify correct private object deletion, unrelated keys untouched, expired playback refused and retry behavior for failed deletion. Check 200-row batches and provider mismatch. Recover authorized synthetic bytes in quarantine only. Enforce approved deletion during backup expiry.
- [ ] JOB1 Deny missing or invalid Bearer credentials on both job routes. Verify single scheduler invocations, no duplicate work, successful sweep, activity summaries, timeout monitoring and alerts.

## Audit and closeout

- [ ] AUD1 Correlate login, sampled failures and limits, logout, revocation, administrator changes, mentor decisions and resource denials across A/B and replacement. Compare unique IDs, timestamps, actors, institution, reason and outcomes. Require operator identity through pool. No routine playback logging.
- [ ] AUD2 Verify reviewer-only reads and runtime denial of update, delete, truncate, disable and forged privileged audit writes. Check oversized, malicious and sensitive input without exporting values. Inspect application, platform and DB logs for leaks.
- [ ] AUD3 In an approved disposable clone force audit failure on critical state changes. Confirm atomic rollback including sessions. A denial logging failure must preserve denial. Measure sampling, storage growth and alerts.
- [ ] AUD4 Record owner ability to alter history and service ability to assert context. Obtain written retention, hold, reviewer, off-site integrity and deletion decisions. Verify independent digest comparison if selected. No assumed legal period.
- [ ] END Stop temporary jobs and revoke temporary credentials. Remove authorized disposable fixtures, restore copies and test objects per policy. Preserve protected audit evidence and shared approved resources. Review failures before any next authorization. Phase 01 remains PARTIAL.
