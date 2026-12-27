-- Services autonomes de MARKET : aucune ligne de stock ni vente n'est créée.
CREATE TABLE IF NOT EXISTS market_services (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 2 AND 160),
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'Service',
  pricing_mode TEXT NOT NULL DEFAULT 'quote' CHECK (pricing_mode IN ('fixed','from','quote')),
  price_gnf BIGINT CHECK (price_gnf IS NULL OR price_gnf >= 0),
  public_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','paused')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(company_id,id),
  CHECK ((pricing_mode='quote') OR price_gnf IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS market_services_public_idx
  ON market_services(status,public_enabled,company_id)
  WHERE public_enabled=TRUE AND status='published';
CREATE INDEX IF NOT EXISTS market_services_company_idx
  ON market_services(company_id,updated_at DESC);
CREATE TABLE IF NOT EXISTS market_service_requests (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  service_id BIGINT NOT NULL,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  customer_message TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','contacted','quoted','declined','completed')),
  merchant_note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(company_id,service_id) REFERENCES market_services(company_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS market_service_requests_company_idx
  ON market_service_requests(company_id,created_at DESC);
