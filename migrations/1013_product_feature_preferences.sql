ALTER TABLE company_settings
  ADD COLUMN IF NOT EXISTS feature_preferences JSONB NOT NULL DEFAULT '{}'::jsonb;
