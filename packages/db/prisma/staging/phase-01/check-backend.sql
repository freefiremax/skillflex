-- Staging only. Execute in a fresh session as one transaction, including ROLLBACK.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '12s';
DO $test$
DECLARE
  uid text := gen_random_uuid()::text;
  sid text := gen_random_uuid()::text;
  client text;
BEGIN
  IF current_user <> 'postgres' OR EXISTS (
    SELECT FROM pg_trigger WHERE tgrelid IN ('public.users'::regclass,'public.student_profiles'::regclass,
      'public.support_messages'::regclass,'public.battle_attempts'::regclass) AND NOT tgisinternal
  ) THEN RAISE EXCEPTION 'Unexpected role or application trigger'; END IF;
  INSERT INTO public.users(id,email,"passwordHash",name,role,"isActive","updatedAt")
    VALUES(uid,uid||'@example.invalid','disabled','Staging SQL rehearsal','student',false,now());
  INSERT INTO public.student_profiles(id,"userId","preferredLanguages") VALUES(sid,uid,'[]');
  INSERT INTO public.battle_attempts(id,"studentId",mode,score,total) VALUES(gen_random_uuid()::text,sid,'quiz',1,2);
  INSERT INTO public.support_messages(id,"userId",sender,body) VALUES(gen_random_uuid()::text,uid,'user','Staging SQL rehearsal');
  IF NOT EXISTS (SELECT FROM public.battle_attempts WHERE "studentId"=sid AND "durationSeconds"=0)
     OR NOT EXISTS (SELECT FROM public.support_messages WHERE "userId"=uid AND "createdAt" IS NOT NULL)
  THEN RAISE EXCEPTION 'Backend read/write check failed'; END IF;
  FOREACH client IN ARRAY ARRAY['anon','authenticated'] LOOP
    EXECUTE format('SET LOCAL ROLE %I',client);
    IF current_user <> client THEN RAISE EXCEPTION 'Role change failed'; END IF;
    BEGIN
      PERFORM 1 FROM public.battle_attempts LIMIT 0;
      RAISE EXCEPTION 'Unexpected battle read access';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
      PERFORM 1 FROM public.support_messages LIMIT 0;
      RAISE EXCEPTION 'Unexpected support read access';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    RESET ROLE;
  END LOOP;
END
$test$;
SELECT current_user AS runner, (SELECT count(*) FROM public.battle_attempts) AS test_attempts,
       (SELECT count(*) FROM public.support_messages) AS test_messages;
ROLLBACK;
