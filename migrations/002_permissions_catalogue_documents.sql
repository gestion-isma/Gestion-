-- Extension additive : permissions par rôle, enrichissement catalogue et identité documentaire.
ALTER TABLE products ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN IF NOT EXISTS barcode TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS min_stock NUMERIC(14,3) NOT NULL DEFAULT 5;
CREATE INDEX IF NOT EXISTS products_company_barcode_idx ON products(company_id, barcode) WHERE barcode IS NOT NULL;
CREATE TABLE IF NOT EXISTS role_permissions (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(company_id, role)
);
ALTER TABLE company_settings ADD COLUMN IF NOT EXISTS logo_url TEXT;
ALTER TABLE company_settings ADD COLUMN IF NOT EXISTS document_footer TEXT NOT NULL DEFAULT 'Merci pour votre confiance.';
ALTER TABLE company_settings ADD COLUMN IF NOT EXISTS show_platform_branding BOOLEAN NOT NULL DEFAULT TRUE;
