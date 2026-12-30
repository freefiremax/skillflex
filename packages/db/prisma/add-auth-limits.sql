-- API connections must own this table or have a reviewed backend-only RLS policy.
-- Run in a single transaction. Reject name collisions before changing permissions.
CREATE TABLE IF NOT EXISTS public.auth_limits (
  key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL
);
DO $$
BEGIN
  IF (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'auth_limits' AND is_nullable = 'NO'
        AND ((column_name = 'key' AND data_type = 'text')
          OR (column_name = 'attempts' AND data_type = 'integer')
          OR (column_name = 'expiresAt' AND data_type = 'timestamp with time zone' AND datetime_precision = 3))) <> 3
    OR NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.auth_limits'::regclass AND contype = 'p'
        AND pg_get_constraintdef(oid) = 'PRIMARY KEY (key)'
    ) THEN
    RAISE EXCEPTION 'Review incompatible auth_limits before proceeding';
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS "auth_limits_expiresAt_idx" ON public.auth_limits ("expiresAt");
ALTER TABLE public.auth_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.auth_limits FROM PUBLIC;
-- Supabase default grants can include TRUNCATE, which row policies do not cover.
DO $$
DECLARE client_role text;
BEGIN
  FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON public.auth_limits FROM %I', client_role);
  END LOOP;
END $$;
