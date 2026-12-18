-- Profil utilisateur et journal indépendant des suppressions définitives.
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT;

CREATE TABLE IF NOT EXISTS platform_deletion_log (
  id BIGSERIAL PRIMARY KEY,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('user','company','record')),
  entity_id BIGINT,
  company_id BIGINT,
  actor_user_id BIGINT,
  entity_label TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS platform_deletion_log_deleted_at_idx
  ON platform_deletion_log(deleted_at DESC);
