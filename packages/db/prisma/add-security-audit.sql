-- After add-auth-sessions.sql. Run as migration operator in ONE transaction.
-- Precreate skillflex_audit_owner and skillflex_audit_reader NOLOGIN NOINHERIT.
SET LOCAL search_path = pg_catalog, pg_temp;
DO $$
BEGIN
  IF current_setting('search_path') <> 'pg_catalog, pg_temp'
    OR (SELECT count(*) FROM pg_roles WHERE rolname IN ('skillflex_audit_owner','skillflex_audit_reader')
      AND NOT (rolsuper OR rolcanlogin OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication OR rolinherit)) <> 2
    OR EXISTS (SELECT FROM pg_auth_members WHERE member IN
      ('skillflex_audit_owner'::regrole,'skillflex_audit_reader'::regrole))
    OR EXISTS (SELECT FROM pg_roles WHERE (rolname IN ('anon','authenticated')
        OR (NOT rolsuper AND pg_has_role(oid,'skillflex_auth_api','MEMBER'))) AND
      (pg_has_role(oid,'skillflex_audit_owner','MEMBER') OR pg_has_role(oid,'skillflex_audit_reader','MEMBER')))
    OR EXISTS (SELECT FROM pg_namespace WHERE nspname='sf_audit' AND nspowner<>'skillflex_audit_owner'::regrole)
  THEN RAISE EXCEPTION 'Review audit prerequisites and role separation'; END IF;
END $$;

CREATE SCHEMA IF NOT EXISTS sf_audit AUTHORIZATION skillflex_audit_owner;
REVOKE ALL ON SCHEMA sf_audit FROM PUBLIC;
GRANT USAGE ON SCHEMA sf_audit TO skillflex_auth_api, skillflex_audit_reader;
GRANT USAGE ON SCHEMA public TO skillflex_audit_owner;
GRANT SELECT (id,role) ON public.users TO skillflex_audit_owner;
GRANT SELECT (id,"orgId") ON public.cohorts TO skillflex_audit_owner;
DROP POLICY IF EXISTS audit_cohort ON public.cohorts;
CREATE POLICY audit_cohort ON public.cohorts FOR SELECT TO skillflex_audit_owner USING (true);
DROP POLICY IF EXISTS audit_principal ON public.users;
CREATE POLICY audit_principal ON public.users FOR SELECT TO skillflex_audit_owner USING (true);

SET LOCAL ROLE skillflex_audit_owner;
CREATE TABLE IF NOT EXISTS sf_audit.events (
  event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  kind text NOT NULL CHECK (kind IN (
    'organization_created','cohort_created','track_created','assignment_created',
    'login','logout','session_revoked','account_enabled','account_disabled','account_deleted',
    'credential_changed','email_changed','admin_provisioned','admin_assigned','admin_removed',
    'admin_restored','role_changed','membership_added','membership_removed','membership_changed',
    'mentor_registered','mentor_approved','mentor_revoked','mentor_reapproved','mentor_removed',
    'login_failed','auth_limited','approval_denied','privilege_denied','unverified_denied',
    'institution_denied','cross_institution_denied','admin_denied','recording_denied','assignment_denied','former_mentor_denied','session_denied')),
  actor_id text CHECK (actor_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  actor_role text CHECK (actor_role IN ('student','mentor','college_admin','platform_admin','service','database_operator')),
  target_id text CHECK (target_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  institution_id text CHECK (institution_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  outcome text NOT NULL CHECK (outcome IN ('success','denied')),
  reason text CHECK (reason IN ('identity_verified','review_failed','access_withdrawn','review_renewed')),
  previous_role text CHECK (previous_role IN ('student','mentor','college_admin','platform_admin')),
  new_role text CHECK (new_role IN ('student','mentor','college_admin','platform_admin')),
  request_id uuid,
  -- At most one denial sample per kind and actor shard each UTC minute.
  sample_minute bigint, shard smallint,
  CHECK ((outcome='success' AND sample_minute IS NULL AND shard IS NULL) OR
         (outcome='denied' AND sample_minute IS NOT NULL AND shard IS NOT NULL AND shard BETWEEN 0 AND 15))
);
ALTER TABLE sf_audit.events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sf_audit.events FROM PUBLIC, skillflex_auth_api, skillflex_audit_reader;
GRANT SELECT ON sf_audit.events TO skillflex_audit_reader;
DROP POLICY IF EXISTS audit_read ON sf_audit.events;
CREATE POLICY audit_read ON sf_audit.events FOR SELECT TO skillflex_audit_reader USING (true);
CREATE INDEX IF NOT EXISTS audit_time ON sf_audit.events(occurred_at);
CREATE INDEX IF NOT EXISTS audit_subject ON sf_audit.events(target_id,kind,occurred_at);
CREATE UNIQUE INDEX IF NOT EXISTS audit_samples ON sf_audit.events(kind,sample_minute,shard)
  WHERE outcome='denied';

-- No generic event or JSON writer. Only trigger functions may record state changes.
CREATE OR REPLACE FUNCTION sf_audit.capture() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  subject text; institution text; old_role text; next_role text;
  actor text := session_user; actor_type text := 'database_operator';
  actions text[] := '{}'; action text; decision text;
  correlation uuid := nullif(current_setting('skillflex.request_id',true),'')::uuid;
  runtime boolean := (SELECT NOT rolsuper AND pg_has_role(oid,'skillflex_auth_api','MEMBER') FROM pg_roles WHERE rolname=session_user);
BEGIN
  IF runtime THEN actor_type := 'service'; END IF;
  IF TG_TABLE_SCHEMA='sf_auth' AND TG_TABLE_NAME='sessions' THEN
    IF TG_OP='INSERT' THEN
      subject := NEW.user_id;
      actions := ARRAY['login'];
    ELSE
      IF OLD.expires_at<=statement_timestamp() THEN RETURN NULL; END IF;
      subject := OLD.user_id;
      actions := ARRAY['session_revoked'];
      IF pg_trigger_depth()=1 AND runtime THEN actions := actions || ARRAY['logout']; END IF;
    END IF;
    IF TG_OP='INSERT' OR 'logout'=ANY(actions) THEN
      actor := subject;
      SELECT role INTO actor_type FROM public.users WHERE id=subject;
    END IF;
  ELSIF TG_TABLE_NAME IN ('organizations','cohorts','tracks','assignments') THEN
    subject := NEW.id;
    IF TG_TABLE_NAME='organizations' THEN institution := NEW.id; END IF;
    IF TG_TABLE_NAME='cohorts' THEN institution := NEW."orgId"; END IF;
    IF runtime THEN
      SELECT id,role INTO actor,actor_type FROM public.users
        WHERE id=current_setting('skillflex.actor',true)
        AND role=CASE WHEN TG_TABLE_NAME='cohorts' THEN 'college_admin' ELSE 'platform_admin' END;
      IF NOT FOUND OR correlation IS NULL THEN RAISE EXCEPTION 'Missing administrator context' USING ERRCODE='42501'; END IF;
    END IF;
    actions := ARRAY[CASE TG_TABLE_NAME WHEN 'organizations' THEN 'organization_created'
      WHEN 'cohorts' THEN 'cohort_created' WHEN 'tracks' THEN 'track_created' ELSE 'assignment_created' END];
  ELSIF TG_TABLE_NAME='users' THEN
    subject := coalesce(NEW.id,OLD.id);
    old_role := OLD.role;
    next_role := NEW.role;
    IF TG_OP='DELETE' THEN actions := ARRAY['account_deleted']; END IF;
    IF old_role IS DISTINCT FROM next_role THEN
      IF old_role IN ('college_admin','platform_admin') THEN
        actions := actions || ARRAY['admin_removed'];
      END IF;
      IF next_role IN ('college_admin','platform_admin') THEN
        IF runtime THEN RAISE EXCEPTION 'Operator required' USING ERRCODE='42501'; END IF;
        actions := array_append(actions,CASE WHEN TG_OP='INSERT' THEN 'admin_provisioned'
          WHEN EXISTS (SELECT FROM sf_audit.events WHERE target_id=subject AND kind='admin_removed'
            AND previous_role=next_role) THEN 'admin_restored' ELSE 'admin_assigned' END);
      ELSIF TG_OP='UPDATE' AND cardinality(actions)=0 THEN actions := ARRAY['role_changed']; END IF;
    END IF;
    IF TG_OP='UPDATE' THEN
      IF OLD."isActive" IS DISTINCT FROM NEW."isActive" THEN
        actions := array_append(actions,CASE WHEN NEW."isActive" THEN 'account_enabled' ELSE 'account_disabled' END);
      END IF;
      IF OLD."passwordHash" IS DISTINCT FROM NEW."passwordHash" THEN actions := actions || ARRAY['credential_changed']; END IF;
      IF OLD.email IS DISTINCT FROM NEW.email THEN actions := actions || ARRAY['email_changed']; END IF;
    END IF;
  ELSIF TG_TABLE_NAME='mentor_profiles' THEN
    subject := coalesce(NEW."userId",OLD."userId");
    IF TG_OP='UPDATE' AND OLD."userId"<>NEW."userId" AND (OLD."isVerified" OR NEW."isVerified") THEN
      RAISE EXCEPTION 'Revoke verification before transferring profile';
    END IF;
    IF TG_OP='INSERT' THEN actions := ARRAY['mentor_registered']; END IF;
    IF TG_OP='DELETE' THEN actions := ARRAY['mentor_removed'];
    ELSIF (TG_OP='INSERT' AND NEW."isVerified") OR
          (TG_OP='UPDATE' AND OLD."isVerified" IS DISTINCT FROM NEW."isVerified") THEN
      decision := nullif(current_setting('skillflex.decision',true),'');
      IF runtime OR decision IS NULL OR
        (NEW."isVerified" AND decision NOT IN ('identity_verified','review_renewed')) OR
        (NOT NEW."isVerified" AND decision NOT IN ('review_failed','access_withdrawn'))
      THEN RAISE EXCEPTION 'Trusted operator and explicit mentor decision required' USING ERRCODE='42501'; END IF;
      actions := array_append(actions,CASE WHEN NOT NEW."isVerified" THEN 'mentor_revoked'
        WHEN EXISTS (SELECT FROM sf_audit.events WHERE target_id=subject AND kind='mentor_revoked')
          THEN 'mentor_reapproved' ELSE 'mentor_approved' END);
    END IF;
  ELSIF TG_TABLE_NAME='org_memberships' THEN
    IF TG_OP='UPDATE' AND (OLD."userId",OLD."orgId",OLD.role) IS NOT DISTINCT FROM
      (NEW."userId",NEW."orgId",NEW.role) THEN RETURN NULL; END IF;
    old_role := OLD.role;
    next_role := NEW.role;
    IF TG_OP='UPDATE' AND (OLD."userId",OLD."orgId") IS DISTINCT FROM (NEW."userId",NEW."orgId") THEN
      INSERT INTO sf_audit.events(kind,actor_id,actor_role,target_id,institution_id,outcome,previous_role,request_id)
        VALUES ('membership_removed',actor,actor_type,OLD."userId",OLD."orgId",'success',old_role,correlation);
      actions := ARRAY['membership_added'];
    ELSE
      actions := ARRAY[CASE TG_OP WHEN 'INSERT' THEN 'membership_added' WHEN 'DELETE' THEN 'membership_removed'
        ELSE 'membership_changed' END];
    END IF;
    subject := coalesce(NEW."userId",OLD."userId");
    institution := coalesce(NEW."orgId",OLD."orgId");
  END IF;
  FOREACH action IN ARRAY actions LOOP
    INSERT INTO sf_audit.events(kind,actor_id,actor_role,target_id,institution_id,outcome,reason,
      previous_role,new_role,request_id)
    VALUES(action,actor,actor_type,subject,institution,'success',
      CASE WHEN action IN ('mentor_approved','mentor_revoked','mentor_reapproved') THEN decision END,
      old_role,next_role,correlation);
  END LOOP;
  RETURN NULL;
END $$;

-- Only authenticated IDs resolved by the server are passed here. Never accept raw request metadata.
CREATE OR REPLACE FUNCTION sf_audit.denied(code text, principal text, resource text, correlation uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET lock_timeout='200ms' AS $$
DECLARE actor text; actor_type text; institution text;
BEGIN
  IF code IS NULL OR code NOT IN ('login_failed','auth_limited','approval_denied','privilege_denied',
    'unverified_denied','institution_denied','cross_institution_denied','admin_denied','recording_denied','assignment_denied','former_mentor_denied','session_denied')
    OR correlation IS NULL OR (resource IS NOT NULL AND resource !~ '^c[a-z0-9]{24}$')
  THEN RAISE EXCEPTION 'Invalid denial category or metadata' USING ERRCODE='22023'; END IF;
  SELECT id,role INTO actor,actor_type FROM public.users WHERE id=principal;
  IF code='cross_institution_denied' THEN
    SELECT "orgId" INTO institution FROM public.cohorts WHERE id=resource;
    IF NOT FOUND THEN code := 'institution_denied'; resource := NULL; END IF;
  END IF;
  INSERT INTO sf_audit.events(kind,actor_id,actor_role,target_id,institution_id,outcome,request_id,sample_minute,shard)
  VALUES(code,actor,actor_type,resource,institution,'denied',correlation,
    floor(extract(epoch FROM clock_timestamp())/60)::bigint,coalesce(hashtext(actor) & 15,0))
  ON CONFLICT DO NOTHING;
  RETURN FOUND;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA sf_audit FROM PUBLIC,skillflex_auth_api,skillflex_audit_reader;
GRANT EXECUTE ON FUNCTION sf_audit.denied(text,text,text,uuid) TO skillflex_auth_api;
RESET ROLE;
DROP TRIGGER IF EXISTS audit_sessions ON sf_auth.sessions;
CREATE TRIGGER audit_sessions AFTER INSERT OR DELETE ON sf_auth.sessions FOR EACH ROW EXECUTE FUNCTION sf_audit.capture();
DROP TRIGGER IF EXISTS audit_users ON public.users;
CREATE TRIGGER audit_users AFTER INSERT OR UPDATE OR DELETE ON public.users FOR EACH ROW EXECUTE FUNCTION sf_audit.capture();
DROP TRIGGER IF EXISTS audit_mentors ON public.mentor_profiles;
CREATE TRIGGER audit_mentors AFTER INSERT OR UPDATE OR DELETE ON public.mentor_profiles FOR EACH ROW EXECUTE FUNCTION sf_audit.capture();
DROP TRIGGER IF EXISTS audit_memberships ON public.org_memberships;
CREATE TRIGGER audit_memberships AFTER INSERT OR UPDATE OR DELETE ON public.org_memberships FOR EACH ROW EXECUTE FUNCTION sf_audit.capture();
DROP TRIGGER IF EXISTS audit_organizations ON public.organizations;
CREATE TRIGGER audit_organizations AFTER INSERT ON public.organizations FOR EACH ROW EXECUTE FUNCTION sf_audit.capture();
DROP TRIGGER IF EXISTS audit_cohorts ON public.cohorts;
CREATE TRIGGER audit_cohorts AFTER INSERT ON public.cohorts FOR EACH ROW EXECUTE FUNCTION sf_audit.capture();
DROP TRIGGER IF EXISTS audit_tracks ON public.tracks;
CREATE TRIGGER audit_tracks AFTER INSERT ON public.tracks FOR EACH ROW EXECUTE FUNCTION sf_audit.capture();
DROP TRIGGER IF EXISTS audit_assignments ON public.assignments;
CREATE TRIGGER audit_assignments AFTER INSERT ON public.assignments FOR EACH ROW EXECUTE FUNCTION sf_audit.capture();

-- Abort on inherited default ACLs or a collision with another owner.
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_class c WHERE c.oid='sf_audit.events'::regclass AND
      (relowner<>'skillflex_audit_owner'::regrole OR relkind<>'r' OR
       EXISTS (SELECT FROM aclexplode(coalesce(relacl,acldefault('r',relowner))) a
         WHERE a.grantee<>'skillflex_audit_owner'::regrole AND
         (a.grantee<>'skillflex_audit_reader'::regrole OR a.privilege_type<>'SELECT'))))
    OR EXISTS (SELECT FROM pg_proc p WHERE p.pronamespace='sf_audit'::regnamespace AND
      (proowner<>'skillflex_audit_owner'::regrole OR NOT prosecdef OR
       EXISTS (SELECT FROM aclexplode(coalesce(proacl,acldefault('f',proowner))) a
         WHERE a.grantee<>'skillflex_audit_owner'::regrole AND
         (a.grantee<>'skillflex_auth_api'::regrole OR p.proname<>'denied'))))
  THEN RAISE EXCEPTION 'Unexpected audit ownership or grants'; END IF;
END $$;
