-- Fondations ISMAGLOBAL MARKET.
-- Migration additive : aucune modification ni suppression des produits, stocks ou ventes existants.
-- Les vitrines et publications sont désactivées par défaut ; aucune donnée n'est publiée automatiquement.

CREATE UNIQUE INDEX IF NOT EXISTS products_company_id_id_market_idx
  ON products(company_id, id);

CREATE TABLE IF NOT EXISTS company_storefronts (
  company_id INTEGER PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  slug TEXT NOT NULL UNIQUE,
  public_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  display_name TEXT,
  description TEXT,
  contact_phone TEXT,
  public_address TEXT,
  city TEXT,
  delivery_available BOOLEAN NOT NULL DEFAULT FALSE,
  pickup_available BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (length(trim(slug)) BETWEEN 3 AND 80)
);

CREATE TABLE IF NOT EXISTS market_listings (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL,
  public_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','published','paused')),
  public_title TEXT,
  public_description TEXT,
  public_category TEXT,
  public_price_gnf BIGINT CHECK (public_price_gnf IS NULL OR public_price_gnf >= 0),
  featured BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT market_listings_company_product_unique UNIQUE(company_id, product_id),
  CONSTRAINT market_listings_product_company_fk
    FOREIGN KEY (company_id, product_id)
    REFERENCES products(company_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS market_listings_public_idx
  ON market_listings(status, public_enabled, company_id)
  WHERE public_enabled = TRUE AND status = 'published';

CREATE INDEX IF NOT EXISTS market_listings_company_idx
  ON market_listings(company_id, updated_at DESC);
