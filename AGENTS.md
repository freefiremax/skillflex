# SkillFlex maintenance

Step 10 requires packages/db/prisma/add-security-audit.sql after add-auth-sessions.sql. Read the Step 10 runbook for the two private roles and guarded local suites. Keep verified mentor decisions with named database operators only. Use transaction-local structured reasons and preserve fail-closed triggers. Never give audit ownership, table access or reader membership to the runtime. Do not reuse developer seed data on shared systems.

For Step 9 regression, use the isolated socket-only fixture instructions in docs/phase-01-security.md. SF_LOCAL_FIXTURES=1 separates the synthetic operator from the restricted sf9 API client. Never apply tests/restricted-business.sql to shared or hosted databases. Run tests/business-boundaries.test.mjs separately. The service profile relies on API actor checks and cannot establish database tenant isolation.

**Production boundary.** The owner confirmed on 2026-12-29 that `skillflex-staging` serves the live site. Do not connect to it or run any checks, migrations, restores or reversals there. Only use a separate database independently verified to have no live traffic, credentials, jobs or integrations.

The separate test project kachra contains unrelated public tables. Never run SkillFlex setup, seed, resets or migrations against its public schema. The Phase 01 hosted test used only a private schema inside a rolled-back transaction.

Read PROJECT_CONTEXT.md, PROJECT_STATUS.md, HANDOFF.md and the newest CHANGELOG.md entries before resuming. Check branch and local changes. Keep security decisions and test evidence current. Use an isolated test database. Never run the destructive seed or reset against shared data. Preserve human assessment, the cross-college mentor pool, seven-day switching and four-minute attendance.

For Phase 01, consult docs/phase-01-security.md before integration. The application suite requires NODE_ENV=test and matching local TEST_DATABASE_URL and DATABASE_URL. Run tests/migrations.test.mjs separately with MIGRATION_TEST_DATABASE_URL pointing to the disposable pre-change phase_migrations database. A skipped database suite does not establish readiness. Never record secrets or signed links in project memory.

Session verification now requires packages/db/prisma/add-auth-sessions.sql after both earlier Phase 01 scripts. Read the Step 8 prerequisites in docs/phase-01-security.md. Use separate migration and runtime roles. Never grant the function owner to the runtime or expose sf_auth. Run tests/auth-sessions.test.mjs separately using AUTH_TEST_ADMIN_URL only on an isolated socket-only disposable cluster with the dedicated phase8_auth template. Account changes invalidate sessions. Obtain fresh tokens through login in tests.
