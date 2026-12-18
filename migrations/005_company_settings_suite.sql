-- Paramétrage avancé multi-entreprises. Migration additive, sans suppression de données.
CREATE TABLE IF NOT EXISTS company_locations (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  location_type TEXT NOT NULL DEFAULT 'Boutique' CHECK (location_type IN ('Boutique','Agence','Entrepôt','Succursale')),
  address TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(company_id,name)
);
CREATE INDEX IF NOT EXISTS company_locations_company_idx ON company_locations(company_id,active);
CREATE TABLE IF NOT EXISTS company_payment_methods (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  method_code TEXT NOT NULL,
  label TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  instructions TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(company_id,method_code)
);
CREATE TABLE IF NOT EXISTS notification_preferences (
  company_id INTEGER PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  low_stock BOOLEAN NOT NULL DEFAULT TRUE,
  sales BOOLEAN NOT NULL DEFAULT TRUE,
  payments BOOLEAN NOT NULL DEFAULT TRUE,
  security BOOLEAN NOT NULL DEFAULT TRUE,
  recipients TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS app_notifications (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS app_notifications_company_idx ON app_notifications(company_id,created_at DESC);
CREATE TABLE IF NOT EXISTS backup_history (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  backup_type TEXT NOT NULL DEFAULT 'export_json',
  file_name TEXT NOT NULL,
  record_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS location_id BIGINT REFERENCES company_locations(id) ON DELETE SET NULL;
ALTER TABLE company_settings ADD COLUMN IF NOT EXISTS language TEXT NOT NULL DEFAULT 'fr';
ALTER TABLE company_settings ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT 'Africa/Conakry';
ALTER TABLE company_settings ADD COLUMN IF NOT EXISTS tax_rate NUMERIC(7,3) NOT NULL DEFAULT 0;
ALTER TABLE company_settings ADD COLUMN IF NOT EXISTS tax_enabled BOOLEAN NOT NULL DEFAULT FALSE;
