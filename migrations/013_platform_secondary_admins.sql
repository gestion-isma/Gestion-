ALTER TABLE users
  ADD COLUMN IF NOT EXISTS platform_admin_type TEXT NOT NULL DEFAULT 'owner';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'users_platform_admin_type_check'
      AND conrelid = 'users'::regclass
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT users_platform_admin_type_check
      CHECK (platform_admin_type IN ('owner','secondary'));
  END IF;
END $$;

UPDATE users
SET platform_admin_type='owner'
WHERE is_platform_admin=TRUE AND (platform_admin_type IS NULL OR platform_admin_type NOT IN ('owner','secondary'));

CREATE INDEX IF NOT EXISTS users_platform_secondary_admins_idx
  ON users (created_at DESC)
  WHERE is_platform_admin=TRUE AND platform_admin_type='secondary';
