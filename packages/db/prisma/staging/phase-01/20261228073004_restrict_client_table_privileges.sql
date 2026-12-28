-- SkillFlex Phase 01 isolated staging only. No account or application data changes.
-- Recovery inventory: 29 public tables owned by postgres, no policies, no column ACLs.
-- RLS originally enabled only on live_class_registrations, live_classes, live_sessions, mentor_availability, pronunciation_attempts.
-- Original table ACL on each table and postgres public TABLE defaults:
-- {postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}
-- Preserve owner and service_role. Do not restore broad client grants on a live application.
DO $skillflex$
DECLARE
  table_names constant text[] := ARRAY['activity_checkpoints','assignments','attendance_decision_audits','attendance_decisions','attendance_summaries','cohorts','consent_records','feedback','learning_activity_sessions','lesson_assets','lessons','live_class_registrations','live_classes','live_sessions','media_assets','mentor_assignments','mentor_availability','mentor_profiles','mentor_switch_events','modules','org_memberships','organizations','pronunciation_attempts','student_profiles','submissions','subscriptions','tracks','users','weekly_plans'];
  tbl text;
  phase integer;
  audit record;
  initial_state jsonb;
  observed_state jsonb;
BEGIN
  PERFORM set_config('lock_timeout','3s',true);
  PERFORM set_config('statement_timeout','25s',true);
  IF current_user <> 'postgres' OR current_database() <> 'postgres' OR current_setting('server_version_num')::int / 10000 <> 17 THEN
    RAISE EXCEPTION 'Unexpected staging connection';
  END IF;
  -- Restrict the transaction to the reviewed objects. No cascading operations.
  FOREACH tbl IN ARRAY table_names LOOP
    EXECUTE format('LOCK TABLE public.%I IN ACCESS EXCLUSIVE MODE NOWAIT',tbl);
  END LOOP;
  FOR phase IN 1..2 LOOP
    SELECT * INTO STRICT audit FROM (WITH targets AS (SELECT c.oid,c.relname::text AS relname,c.relowner,c.relacl,c.relrowsecurity,c.relforcerowsecurity FROM pg_catalog.pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p','f')), state AS (
SELECT
(SELECT array_agg(relname ORDER BY relname COLLATE "C") FROM targets) AS names,
(SELECT coalesce(array_agg(relname ORDER BY relname COLLATE "C") FILTER (WHERE relrowsecurity),ARRAY[]::text[]) FROM targets) AS enabled,
(SELECT count(*) FROM targets WHERE relowner <> 'postgres'::regrole OR relforcerowsecurity OR relacl IS NULL) AS wrong_owner,
(SELECT count(*) FROM pg_policies WHERE schemaname='public') AS policies,
(SELECT count(*) FROM pg_attribute a JOIN targets t ON a.attrelid=t.oid WHERE a.attacl IS NOT NULL AND NOT a.attisdropped) AS column_overrides,
(SELECT count(*) FROM targets t CROSS JOIN pg_roles r WHERE r.rolname IN ('anon','authenticated') AND has_table_privilege(r.oid,t.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')) AS granted_pairs,
(SELECT count(*) FROM targets t CROSS JOIN pg_roles r WHERE r.rolname IN ('postgres','service_role') AND has_table_privilege(r.oid,t.oid,'SELECT') AND has_table_privilege(r.oid,t.oid,'INSERT') AND has_table_privilege(r.oid,t.oid,'UPDATE') AND has_table_privilege(r.oid,t.oid,'DELETE')) AS server_pairs,
(SELECT count(*) FROM targets t CROSS JOIN LATERAL aclexplode(t.relacl) a WHERE a.grantee IN ('anon'::regrole,'authenticated'::regrole) AND a.grantor='postgres'::regrole AND NOT a.is_grantable) AS initial_acl_count,
(SELECT count(*) FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a WHERE d.defaclrole='postgres'::regrole AND d.defaclnamespace IN (0,'public'::regnamespace) AND d.defaclobjtype='r' AND a.grantee IN (0,'anon'::regrole,'authenticated'::regrole)) AS client_defaults)
SELECT (names=ARRAY['activity_checkpoints','assignments','attendance_decision_audits','attendance_decisions','attendance_summaries','cohorts','consent_records','feedback','learning_activity_sessions','lesson_assets','lessons','live_class_registrations','live_classes','live_sessions','media_assets','mentor_assignments','mentor_availability','mentor_profiles','mentor_switch_events','modules','org_memberships','organizations','pronunciation_attempts','student_profiles','submissions','subscriptions','tracks','users','weekly_plans']::text[] AND enabled=ARRAY['live_class_registrations','live_classes','live_sessions','mentor_availability','pronunciation_attempts']::text[] AND wrong_owner=0 AND policies=0 AND column_overrides=0 AND granted_pairs=58 AND server_pairs=58 AND initial_acl_count=464 AND client_defaults=16) AS initial_ok, (names=ARRAY['activity_checkpoints','assignments','attendance_decision_audits','attendance_decisions','attendance_summaries','cohorts','consent_records','feedback','learning_activity_sessions','lesson_assets','lessons','live_class_registrations','live_classes','live_sessions','media_assets','mentor_assignments','mentor_availability','mentor_profiles','mentor_switch_events','modules','org_memberships','organizations','pronunciation_attempts','student_profiles','submissions','subscriptions','tracks','users','weekly_plans']::text[] AND enabled=names AND wrong_owner=0 AND policies=0 AND column_overrides=0 AND granted_pairs=0 AND server_pairs=58 AND initial_acl_count=0 AND client_defaults=0) AS protected_ok, cardinality(enabled) AS enabled_count,wrong_owner,policies,column_overrides,granted_pairs,server_pairs,initial_acl_count,client_defaults FROM state) AS before_check;
    IF audit.initial_ok IS NOT TRUE THEN RAISE EXCEPTION 'Initial grants or schema do not match staging inventory'; END IF;
    SELECT jsonb_build_object('tables', (SELECT jsonb_agg(jsonb_build_array(c.oid,c.relowner,c.relacl::text,c.relrowsecurity,c.relforcerowsecurity) ORDER BY c.oid) FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relname=ANY(table_names)), 'defaults',(SELECT jsonb_agg(jsonb_build_array(d.defaclnamespace,d.defaclacl::text) ORDER BY d.defaclnamespace) FROM pg_default_acl d WHERE d.defaclrole='postgres'::regrole AND d.defaclobjtype='r' AND d.defaclnamespace IN (0,'public'::regnamespace))) INTO observed_state;
    IF phase=1 THEN initial_state:=observed_state;
    ELSIF initial_state IS DISTINCT FROM observed_state THEN RAISE EXCEPTION 'Rollback did not restore original ACLs'; END IF;
    BEGIN
      ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL PRIVILEGES ON TABLES FROM anon, authenticated;
      FOREACH tbl IN ARRAY table_names LOOP
        EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM PUBLIC, anon, authenticated',tbl);
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',tbl);
      END LOOP;
      SELECT * INTO STRICT audit FROM (WITH targets AS (SELECT c.oid,c.relname::text AS relname,c.relowner,c.relacl,c.relrowsecurity,c.relforcerowsecurity FROM pg_catalog.pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p','f')), state AS (
SELECT
(SELECT array_agg(relname ORDER BY relname COLLATE "C") FROM targets) AS names,
(SELECT coalesce(array_agg(relname ORDER BY relname COLLATE "C") FILTER (WHERE relrowsecurity),ARRAY[]::text[]) FROM targets) AS enabled,
(SELECT count(*) FROM targets WHERE relowner <> 'postgres'::regrole OR relforcerowsecurity OR relacl IS NULL) AS wrong_owner,
(SELECT count(*) FROM pg_policies WHERE schemaname='public') AS policies,
(SELECT count(*) FROM pg_attribute a JOIN targets t ON a.attrelid=t.oid WHERE a.attacl IS NOT NULL AND NOT a.attisdropped) AS column_overrides,
(SELECT count(*) FROM targets t CROSS JOIN pg_roles r WHERE r.rolname IN ('anon','authenticated') AND has_table_privilege(r.oid,t.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')) AS granted_pairs,
(SELECT count(*) FROM targets t CROSS JOIN pg_roles r WHERE r.rolname IN ('postgres','service_role') AND has_table_privilege(r.oid,t.oid,'SELECT') AND has_table_privilege(r.oid,t.oid,'INSERT') AND has_table_privilege(r.oid,t.oid,'UPDATE') AND has_table_privilege(r.oid,t.oid,'DELETE')) AS server_pairs,
(SELECT count(*) FROM targets t CROSS JOIN LATERAL aclexplode(t.relacl) a WHERE a.grantee IN ('anon'::regrole,'authenticated'::regrole) AND a.grantor='postgres'::regrole AND NOT a.is_grantable) AS initial_acl_count,
(SELECT count(*) FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a WHERE d.defaclrole='postgres'::regrole AND d.defaclnamespace IN (0,'public'::regnamespace) AND d.defaclobjtype='r' AND a.grantee IN (0,'anon'::regrole,'authenticated'::regrole)) AS client_defaults)
SELECT (names=ARRAY['activity_checkpoints','assignments','attendance_decision_audits','attendance_decisions','attendance_summaries','cohorts','consent_records','feedback','learning_activity_sessions','lesson_assets','lessons','live_class_registrations','live_classes','live_sessions','media_assets','mentor_assignments','mentor_availability','mentor_profiles','mentor_switch_events','modules','org_memberships','organizations','pronunciation_attempts','student_profiles','submissions','subscriptions','tracks','users','weekly_plans']::text[] AND enabled=ARRAY['live_class_registrations','live_classes','live_sessions','mentor_availability','pronunciation_attempts']::text[] AND wrong_owner=0 AND policies=0 AND column_overrides=0 AND granted_pairs=58 AND server_pairs=58 AND initial_acl_count=464 AND client_defaults=16) AS initial_ok, (names=ARRAY['activity_checkpoints','assignments','attendance_decision_audits','attendance_decisions','attendance_summaries','cohorts','consent_records','feedback','learning_activity_sessions','lesson_assets','lessons','live_class_registrations','live_classes','live_sessions','media_assets','mentor_assignments','mentor_availability','mentor_profiles','mentor_switch_events','modules','org_memberships','organizations','pronunciation_attempts','student_profiles','submissions','subscriptions','tracks','users','weekly_plans']::text[] AND enabled=names AND wrong_owner=0 AND policies=0 AND column_overrides=0 AND granted_pairs=0 AND server_pairs=58 AND initial_acl_count=0 AND client_defaults=0) AS protected_ok, cardinality(enabled) AS enabled_count,wrong_owner,policies,column_overrides,granted_pairs,server_pairs,initial_acl_count,client_defaults FROM state) AS after_check;
      IF audit.protected_ok IS NOT TRUE THEN RAISE EXCEPTION 'Unexpected backend, client, default or RLS state'; END IF;
      IF phase=1 THEN RAISE EXCEPTION USING ERRCODE='PZ001', MESSAGE='Rollback rehearsal'; END IF;
    EXCEPTION WHEN SQLSTATE 'PZ001' THEN
      IF phase<>1 OR SQLERRM <> 'Rollback rehearsal' THEN RAISE; END IF;
    END;
  END LOOP;
END
$skillflex$;
