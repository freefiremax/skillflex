# SkillFlex maintenance

Read PROJECT_CONTEXT.md, PROJECT_STATUS.md, HANDOFF.md and the newest CHANGELOG.md entries before resuming. Check branch and local changes. Keep security decisions and test evidence current. Use an isolated test database. Never run the destructive seed or reset against shared data. Preserve human assessment, the cross-college mentor pool, seven-day switching and four-minute attendance.

For Phase 01, consult docs/phase-01-security.md before integration. The application suite requires NODE_ENV=test and matching local TEST_DATABASE_URL and DATABASE_URL. Run tests/migrations.test.mjs separately with MIGRATION_TEST_DATABASE_URL pointing to the disposable pre-change phase_migrations database. A skipped database suite does not establish readiness. Never record secrets or signed links in project memory.
