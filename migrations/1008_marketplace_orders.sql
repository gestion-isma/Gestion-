-- Demandes de commande ISMAGLOBAL MARKET.
-- Une demande multi-boutiques est scindée en une commande par entreprise.
-- Les demandes restent en attente de confirmation : aucun stock ni aucune vente ne sont modifiés.
CREATE TABLE IF NOT EXISTS market_orders (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  checkout_key TEXT NOT NULL,
  tracking_token_hash TEXT NOT NULL,
  request_fingerprint TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  delivery_method TEXT NOT NULL CHECK (delivery_method IN ('pickup','delivery')),
  delivery_address TEXT,
  customer_note TEXT,
  subtotal_gnf BIGINT NOT NULL CHECK (subtotal_gnf >= 0),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','contacted','declined','cancelled','completed')),
  merchant_note TEXT,
  contacted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT market_orders_checkout_unique UNIQUE(company_id,checkout_key),
  CONSTRAINT market_orders_company_id_unique UNIQUE(company_id,id)
);

CREATE INDEX IF NOT EXISTS market_orders_company_status_idx
  ON market_orders(company_id,status,created_at DESC);
CREATE INDEX IF NOT EXISTS market_orders_tracking_idx
  ON market_orders(tracking_token_hash);

CREATE UNIQUE INDEX IF NOT EXISTS market_listings_company_id_id_unique_idx
  ON market_listings(company_id,id);

CREATE TABLE IF NOT EXISTS market_order_items (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL,
  order_id BIGINT NOT NULL,
  product_id INTEGER NOT NULL,
  listing_id BIGINT NOT NULL REFERENCES market_listings(id) ON DELETE RESTRICT,
  product_title TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price_gnf BIGINT NOT NULL CHECK (unit_price_gnf >= 0),
  line_total_gnf BIGINT NOT NULL CHECK (line_total_gnf >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT market_order_items_order_fk
    FOREIGN KEY(company_id,order_id) REFERENCES market_orders(company_id,id) ON DELETE CASCADE,
  CONSTRAINT market_order_items_product_fk
    FOREIGN KEY(company_id,product_id) REFERENCES products(company_id,id) ON DELETE RESTRICT,
  CONSTRAINT market_order_items_listing_fk
    FOREIGN KEY(company_id,listing_id) REFERENCES market_listings(company_id,id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS market_order_items_order_idx
  ON market_order_items(company_id,order_id,id);
