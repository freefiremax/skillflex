-- SkillFlex Phase 01. Run only in the confirmed staging project's SQL editor.
-- One row of metadata. No application records, secrets or content are read.
WITH objects AS (
  SELECT c.oid, c.relname, c.relkind, c.relowner, c.relrowsecurity
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
), targets AS (
  SELECT * FROM objects WHERE relname IN ('mentor_profiles', 'auth_limits')
)
SELECT
  current_database() AS database_name,
  current_setting('server_version') AS postgres_version,
  has_schema_privilege('public', 'USAGE') AND
    has_schema_privilege('public', 'CREATE') AS schema_access,
  (SELECT count(*) FROM objects WHERE relkind IN ('r','p','f')) AS public_tables,
  (SELECT count(*) FROM objects WHERE relkind IN ('v','m')) AS public_views,
  (SELECT count(*) FROM objects WHERE relkind = 'r' AND relname IN
    ('users','student_profiles','mentor_profiles','mentor_assignments',
     'submissions','media_assets','feedback')) AS core_tables_of_7,
  (SELECT relkind::text FROM targets WHERE relname='mentor_profiles') AS mentor_kind,
  (SELECT pg_has_role(relowner,'USAGE') FROM targets
     WHERE relname='mentor_profiles') AS can_act_as_mentor_owner,
  EXISTS (SELECT FROM pg_catalog.pg_attribute a JOIN targets t ON t.oid=a.attrelid
    WHERE t.relname='mentor_profiles' AND a.attname='isVerified'
      AND a.attnum>0 AND NOT a.attisdropped) AS verification_column,
  (SELECT relkind::text FROM targets WHERE relname='auth_limits') AS limits_kind,
  (SELECT relrowsecurity FROM targets WHERE relname='auth_limits') AS limits_rls,
  EXISTS (SELECT FROM objects WHERE relname='auth_limits_expiresAt_idx') AS expiry_name_used,
  (SELECT count(*) FROM pg_catalog.pg_policy p
    JOIN targets t ON t.oid=p.polrelid) AS target_policies,
  (SELECT count(*) FROM pg_catalog.pg_trigger tr
    JOIN targets t ON t.oid=tr.tgrelid WHERE NOT tr.tgisinternal) AS target_triggers,
  (SELECT count(*) FROM targets t CROSS JOIN pg_catalog.pg_roles r
    WHERE t.relkind IN ('r','p') AND r.rolname IN ('anon','authenticated')
    AND has_table_privilege(r.oid,t.oid,'INSERT, UPDATE, DELETE, TRUNCATE')) AS client_write_grants;
