-- Apply in one transaction as migration operator after add-auth-limits.sql.
-- Prerequisites and recovery in docs/phase-01-security.md. Never grant the
-- function owner role to a runtime login. This schema stays outside PostgREST.
SET LOCAL search_path = pg_catalog, pg_temp;
DO $$
BEGIN
  IF current_setting('search_path') <> 'pg_catalog, pg_temp' THEN
    RAISE EXCEPTION 'Run this migration in one transaction';
  END IF;
  IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('skillflex_auth_owner','skillflex_auth_api')
      AND NOT (rolsuper OR rolcanlogin OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication OR rolinherit)) <> 2
    OR EXISTS (SELECT FROM pg_auth_members WHERE member IN
               ('skillflex_auth_owner'::regrole,'skillflex_auth_api'::regrole))
    OR EXISTS (SELECT FROM pg_namespace WHERE nspname='sf_auth' AND nspowner <> 'skillflex_auth_owner'::regrole)
    OR EXISTS (SELECT FROM pg_roles WHERE rolname IN ('anon','authenticated','skillflex_auth_api') AND (
      pg_has_role(oid,'skillflex_auth_owner','MEMBER') OR has_schema_privilege(oid,'extensions','CREATE')
      OR has_schema_privilege(oid,'public','CREATE')))
    OR EXISTS (SELECT FROM pg_roles WHERE rolname IN ('anon','authenticated') AND
      pg_has_role(oid,'skillflex_auth_api','MEMBER'))
    OR NOT EXISTS (SELECT FROM pg_extension WHERE extname='pgcrypto' AND extnamespace='extensions'::regnamespace)
  THEN RAISE EXCEPTION 'Check dedicated auth roles, schema and extension prerequisites';
  END IF;
END $$;

CREATE SCHEMA IF NOT EXISTS sf_auth AUTHORIZATION skillflex_auth_owner;
REVOKE ALL ON SCHEMA sf_auth FROM PUBLIC;
GRANT USAGE ON SCHEMA sf_auth TO skillflex_auth_api;
GRANT USAGE ON SCHEMA public, extensions TO skillflex_auth_owner;
GRANT EXECUTE ON FUNCTION extensions.crypt(text,text), extensions.gen_salt(text,integer) TO skillflex_auth_owner;
GRANT SELECT (id,email,name,role,"isActive","passwordHash"), REFERENCES (id) ON public.users TO skillflex_auth_owner;
GRANT SELECT (id,"userId","preferredLanguages","cohortId") ON public.student_profiles TO skillflex_auth_owner;
GRANT SELECT (id,"userId",headline,bio,languages,skills,"maxActiveStudents","isAcceptingStudents","isVerified")
  ON public.mentor_profiles TO skillflex_auth_owner;
GRANT SELECT ("userId","orgId") ON public.org_memberships TO skillflex_auth_owner;
GRANT SELECT (id,name) ON public.organizations, public.cohorts TO skillflex_auth_owner;

DO $$
DECLARE rel text;
BEGIN
  FOREACH rel IN ARRAY ARRAY['users','student_profiles','mentor_profiles','org_memberships','organizations','cohorts'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS sf_auth_owner_read ON public.%I', rel);
    EXECUTE format('CREATE POLICY sf_auth_owner_read ON public.%I FOR SELECT TO skillflex_auth_owner USING (true)', rel);
  END LOOP;
END $$;

SET LOCAL ROLE skillflex_auth_owner;
CREATE TABLE IF NOT EXISTS sf_auth.sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sf_auth.sessions(user_id);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sf_auth.sessions(expires_at);
ALTER TABLE sf_auth.sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sf_auth.sessions FROM PUBLIC, skillflex_auth_api;

-- Only this entry point can mint a session. Always spend one bcrypt comparison.
CREATE OR REPLACE FUNCTION sf_auth.login(address text, password_input text, ttl integer)
RETURNS jsonb LANGUAGE plpgsql STRICT SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE uid text; stored text; salt text; account record; sid uuid;
BEGIN
  IF ttl NOT BETWEEN 1 AND 2592000 OR length(address) NOT BETWEEN 1 AND 254
    OR octet_length(password_input) NOT BETWEEN 1 AND 72 THEN RETURN NULL; END IF;
  SELECT id,"passwordHash" INTO uid,stored FROM public.users WHERE email=address;
  -- bcryptjs uses 2a. Same layout for corrected 2b/2y hashes.
  IF stored ~ '^\$2[aby]\$(0[4-9]|1[0-4])\$[./A-Za-z0-9]{53}$' THEN
    salt := '$2a$' || substr(stored,5);
  ELSE
    salt := extensions.gen_salt('bf',10);
    uid := NULL;
  END IF;
  IF extensions.crypt(password_input,salt) IS DISTINCT FROM salt OR uid IS NULL THEN RETURN NULL; END IF;

  -- Serialize final approval with changes to this principal. Re-read using a
  -- fresh snapshot after the lock, including the credential originally checked.
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Login requires read committed';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(uid, 801));
  SELECT u.name,u.role,s.id AS student,m.id AS mentor,m."isVerified" AS verified INTO account
    FROM public.users u LEFT JOIN public.student_profiles s ON s."userId"=u.id
    LEFT JOIN public.mentor_profiles m ON m."userId"=u.id
    WHERE u.id=uid AND u."isActive" AND u.email=address AND u."passwordHash"=stored;
  IF NOT FOUND OR account.role NOT IN ('student','mentor','college_admin','platform_admin')
    OR (account.role='student' AND account.student IS NULL) THEN RETURN NULL; END IF;
  IF account.role='mentor' AND account.verified IS NOT TRUE THEN RETURN '{"pending":true}'::jsonb; END IF;

  DELETE FROM sf_auth.sessions WHERE id IN
    (SELECT id FROM sf_auth.sessions WHERE expires_at<=now() ORDER BY expires_at LIMIT 50 FOR UPDATE SKIP LOCKED);
  INSERT INTO sf_auth.sessions(user_id, expires_at) VALUES (uid,clock_timestamp()+make_interval(secs=>ttl))
    RETURNING id INTO sid;
  RETURN jsonb_build_object('sid',sid,'id',uid,'name',account.name,'email',address,'role',account.role,
                            'studentId',account.student,'mentorId',account.mentor);
END $$;

-- The caller must possess both the random session handle and matching user ID.
-- Fetch the larger /me projection only on demand.
CREATE OR REPLACE FUNCTION sf_auth.resolve(handle uuid, uid text, details boolean)
RETURNS jsonb LANGUAGE sql STABLE STRICT SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT jsonb_build_object('id',u.id,'name',u.name,'email',u.email,'role',u.role,
    'studentId',s.id,'mentorId',m.id) ||
    CASE WHEN details THEN jsonb_build_object(
      'org',(SELECT jsonb_build_object('id',o.id,'name',o.name) FROM public.org_memberships b
             JOIN public.organizations o ON o.id=b."orgId" WHERE b."userId"=u.id ORDER BY o.id LIMIT 1),
      'student',CASE WHEN s.id IS NOT NULL THEN jsonb_build_object('id',s.id,'preferredLanguages',s."preferredLanguages",
        'cohort',(SELECT name FROM public.cohorts WHERE id=s."cohortId")) END,
      'mentor',CASE WHEN m.id IS NOT NULL THEN jsonb_build_object('id',m.id,'headline',m.headline,'bio',m.bio,
        'languages',m.languages,'skills',m.skills,'maxActiveStudents',m."maxActiveStudents",
        'isAcceptingStudents',m."isAcceptingStudents") END)
    ELSE '{}'::jsonb END
  FROM sf_auth.sessions a JOIN public.users u ON u.id=a.user_id
    LEFT JOIN public.student_profiles s ON s."userId"=u.id
    LEFT JOIN public.mentor_profiles m ON m."userId"=u.id
  WHERE a.id=handle AND a.user_id=uid AND a.expires_at>statement_timestamp() AND u."isActive"
    AND (u.role<>'student' OR s.id IS NOT NULL) AND (u.role<>'mentor' OR m."isVerified");
$$;

CREATE OR REPLACE FUNCTION sf_auth.logout(handle uuid, uid text)
RETURNS boolean LANGUAGE sql STRICT SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  WITH removed AS (DELETE FROM sf_auth.sessions WHERE id=handle AND user_id=uid RETURNING 1)
  SELECT EXISTS (SELECT FROM removed);
$$;

CREATE OR REPLACE FUNCTION sf_auth.invalidate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE previous_id text; next_id text; uid text; removed integer;
BEGIN
  IF TG_TABLE_NAME='users' THEN
    previous_id := OLD.id;
    next_id := NEW.id;
  ELSE
    IF TG_OP<>'INSERT' THEN previous_id := OLD."userId"; END IF;
    IF TG_OP<>'DELETE' THEN next_id := NEW."userId"; END IF;
  END IF;
  IF current_setting('transaction_isolation')='repeatable read' THEN
    RAISE EXCEPTION 'Use read committed or serializable for identity changes';
  END IF;
  FOR uid IN SELECT DISTINCT x FROM unnest(ARRAY[previous_id,next_id]) x WHERE x IS NOT NULL ORDER BY x LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended(uid,801));
    DELETE FROM sf_auth.sessions WHERE user_id=uid;
    GET DIAGNOSTICS removed = ROW_COUNT;
    RAISE LOG 'auth.invalidate source=% action=% count=%', TG_TABLE_NAME, TG_OP, removed;
  END LOOP;
  RETURN NULL;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA sf_auth FROM PUBLIC, skillflex_auth_api;
GRANT EXECUTE ON FUNCTION sf_auth.login(text,text,integer), sf_auth.resolve(uuid,text,boolean),
  sf_auth.logout(uuid,text) TO skillflex_auth_api;
RESET ROLE;

DROP TRIGGER IF EXISTS sf_account_change ON public.users;
CREATE TRIGGER sf_account_change AFTER UPDATE ON public.users FOR EACH ROW
  WHEN ((OLD.id,OLD.role,OLD."isActive",OLD.email,OLD."passwordHash") IS DISTINCT FROM
        (NEW.id,NEW.role,NEW."isActive",NEW.email,NEW."passwordHash"))
  EXECUTE FUNCTION sf_auth.invalidate();

DROP TRIGGER IF EXISTS sf_identity_link ON public.mentor_profiles;
CREATE TRIGGER sf_identity_link AFTER INSERT OR DELETE ON public.mentor_profiles
  FOR EACH ROW EXECUTE FUNCTION sf_auth.invalidate();
DROP TRIGGER IF EXISTS sf_identity_change ON public.mentor_profiles;
CREATE TRIGGER sf_identity_change AFTER UPDATE ON public.mentor_profiles FOR EACH ROW
  WHEN ((OLD."userId",OLD."isVerified") IS DISTINCT FROM (NEW."userId",NEW."isVerified"))
  EXECUTE FUNCTION sf_auth.invalidate();

DROP TRIGGER IF EXISTS sf_identity_link ON public.student_profiles;
CREATE TRIGGER sf_identity_link AFTER INSERT OR DELETE ON public.student_profiles
  FOR EACH ROW EXECUTE FUNCTION sf_auth.invalidate();
DROP TRIGGER IF EXISTS sf_identity_change ON public.student_profiles;
CREATE TRIGGER sf_identity_change AFTER UPDATE ON public.student_profiles FOR EACH ROW
  WHEN ((OLD."userId",OLD."cohortId") IS DISTINCT FROM (NEW."userId",NEW."cohortId"))
  EXECUTE FUNCTION sf_auth.invalidate();

DROP TRIGGER IF EXISTS sf_identity_link ON public.org_memberships;
CREATE TRIGGER sf_identity_link AFTER INSERT OR DELETE ON public.org_memberships
  FOR EACH ROW EXECUTE FUNCTION sf_auth.invalidate();
DROP TRIGGER IF EXISTS sf_identity_change ON public.org_memberships;
CREATE TRIGGER sf_identity_change AFTER UPDATE ON public.org_memberships FOR EACH ROW
  WHEN ((OLD."userId",OLD."orgId",OLD.role) IS DISTINCT FROM (NEW."userId",NEW."orgId",NEW.role))
  EXECUTE FUNCTION sf_auth.invalidate();

-- Fail the transaction on unexpected default privileges or stale schema objects.
DO $$
BEGIN
  IF (SELECT count(*) FROM pg_proc WHERE pronamespace='sf_auth'::regnamespace) <> 4
    OR EXISTS (SELECT FROM pg_proc p WHERE pronamespace='sf_auth'::regnamespace AND
        (p.proowner<>'skillflex_auth_owner'::regrole OR NOT p.prosecdef OR
         EXISTS (SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
                 WHERE a.grantee NOT IN ('skillflex_auth_owner'::regrole,'skillflex_auth_api'::regrole))))
    OR EXISTS (SELECT FROM pg_class WHERE oid='sf_auth.sessions'::regclass AND
        (relowner<>'skillflex_auth_owner'::regrole OR relkind<>'r' OR
         EXISTS (SELECT FROM aclexplode(coalesce(relacl,acldefault('r',relowner))) a
                 WHERE a.grantee<>'skillflex_auth_owner'::regrole)))
  THEN RAISE EXCEPTION 'Review unexpected private authentication objects or grants';
  END IF;
END $$;
