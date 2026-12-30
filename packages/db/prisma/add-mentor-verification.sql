-- Review existing profiles individually before enabling mentor access.
ALTER TABLE public.mentor_profiles
  ADD COLUMN IF NOT EXISTS "isVerified" BOOLEAN NOT NULL DEFAULT false;

-- IF NOT EXISTS must never silently accept an incompatible legacy approval flag.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'mentor_profiles'
      AND column_name = 'isVerified' AND data_type = 'boolean'
      AND is_nullable = 'NO' AND column_default = 'false'
  ) THEN
    RAISE EXCEPTION 'Review incompatible mentor_profiles.isVerified before proceeding';
  END IF;
END $$;
