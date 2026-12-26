-- Profil multisectoriel compatible avec les entreprises déjà enregistrées.
-- Les valeurs par défaut préservent les comptes et les données existants.
ALTER TABLE companies
  ADD COLUMN IF NOT EXISTS business_type TEXT NOT NULL DEFAULT 'general',
  ADD COLUMN IF NOT EXISTS business_subtype TEXT,
  ADD COLUMN IF NOT EXISTS business_config JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS attributes JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS companies_business_type_idx
  ON companies(business_type);
