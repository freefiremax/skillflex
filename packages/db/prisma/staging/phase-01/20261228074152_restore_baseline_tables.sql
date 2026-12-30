-- SkillFlex Phase 01, reviewed staging baseline only (26a7135).
-- Supply one transaction for the whole file. Do not use on production.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '20s';
SET LOCAL search_path = pg_catalog, public, pg_temp;

DO $preflight$
BEGIN
  IF current_user <> 'postgres' OR current_database() <> 'postgres'
     OR to_regclass('public.users') IS NULL OR to_regclass('public.student_profiles') IS NULL
     OR to_regclass('public.battle_attempts') IS NOT NULL OR to_regclass('public.support_messages') IS NOT NULL
     OR EXISTS (SELECT FROM pg_type WHERE typnamespace = 'public'::regnamespace
                AND typname IN ('battle_attempts','support_messages'))
     OR EXISTS (SELECT FROM pg_constraint WHERE conname IN
                ('battle_attempts_studentId_fkey','support_messages_userId_fkey'))
     OR (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r') <> 29
     OR EXISTS (SELECT FROM pg_class c JOIN pg_roles r ON r.rolname IN ('anon','authenticated')
                WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
                AND (NOT c.relrowsecurity OR has_table_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')))
  THEN RAISE EXCEPTION 'Staging baseline differs from reviewed state'; END IF;
END
$preflight$;

CREATE TABLE IF NOT EXISTS public."battle_attempts" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "total" INTEGER NOT NULL,
    "durationSeconds" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "battle_attempts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "battle_attempts_studentId_createdAt_idx"
    ON public."battle_attempts"("studentId", "createdAt");

CREATE INDEX IF NOT EXISTS "battle_attempts_mode_createdAt_idx"
    ON public."battle_attempts"("mode", "createdAt");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'battle_attempts_studentId_fkey'
    ) THEN
        ALTER TABLE public."battle_attempts"
            ADD CONSTRAINT "battle_attempts_studentId_fkey"
            FOREIGN KEY ("studentId") REFERENCES public."student_profiles"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS public."support_messages" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sender" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "support_messages_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "support_messages_userId_createdAt_idx"
    ON public."support_messages"("userId", "createdAt");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'support_messages_userId_fkey'
    ) THEN
        ALTER TABLE public."support_messages"
            ADD CONSTRAINT "support_messages_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES public."users"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

REVOKE ALL PRIVILEGES ON TABLE public.battle_attempts, public.support_messages FROM PUBLIC, anon, authenticated;
ALTER TABLE public.battle_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;

DO $verify$
DECLARE
  tbl regclass;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['public.battle_attempts'::regclass,'public.support_messages'::regclass] LOOP
    IF NOT EXISTS (SELECT FROM pg_class WHERE oid=tbl AND relrowsecurity AND relowner='postgres'::regrole)
       OR EXISTS (SELECT FROM pg_roles WHERE rolname IN ('anon','authenticated')
                  AND (has_table_privilege(oid,tbl,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
                    OR has_any_column_privilege(oid,tbl,'SELECT,INSERT,UPDATE,REFERENCES')))
       OR NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid=tbl AND contype='p' AND convalidated)
       OR NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid=tbl AND contype='f'
                      AND confrelid=CASE WHEN tbl='public.battle_attempts'::regclass THEN 'public.student_profiles'::regclass ELSE 'public.users'::regclass END
                      AND confdeltype='c' AND confupdtype='c' AND convalidated)
       OR NOT has_table_privilege('postgres',tbl,'SELECT')
       OR NOT has_table_privilege('postgres',tbl,'INSERT')
    THEN RAISE EXCEPTION 'Constraint or access check failed for %',tbl; END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_index WHERE indisvalid AND
      ((indrelid='public.battle_attempts'::regclass AND indexrelid IN
          ('public."battle_attempts_studentId_createdAt_idx"'::regclass, 'public."battle_attempts_mode_createdAt_idx"'::regclass))
       OR (indrelid='public.support_messages'::regclass AND indexrelid='public."support_messages_userId_createdAt_idx"'::regclass))) <> 3
    THEN RAISE EXCEPTION 'Missing application indexes'; END IF;
END
$verify$;
