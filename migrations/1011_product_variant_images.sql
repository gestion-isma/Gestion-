-- Une seule photo principale par variante, isolée par entreprise.
-- Migration additive : aucun produit, stock, lot ou historique existant n'est modifié.
CREATE UNIQUE INDEX IF NOT EXISTS product_variants_company_product_id_unique_idx
  ON product_variants(company_id, product_id, id);

CREATE TABLE IF NOT EXISTS product_variant_images (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  product_id BIGINT NOT NULL,
  variant_id BIGINT NOT NULL,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/webp','image/jpeg','image/png')),
  image_data BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT product_variant_images_variant_fk
    FOREIGN KEY(company_id, product_id, variant_id)
    REFERENCES product_variants(company_id, product_id, id) ON DELETE CASCADE,
  CONSTRAINT product_variant_images_one_per_variant UNIQUE(company_id, variant_id)
);
CREATE INDEX IF NOT EXISTS product_variant_images_product_idx
  ON product_variant_images(company_id, product_id, variant_id);

 
-- Publications indépendantes des variantes dans la vitrine publique.
CREATE TABLE IF NOT EXISTS market_listing_variants (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  listing_id BIGINT NOT NULL,
  variant_id BIGINT NOT NULL,
  public_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  public_price_gnf BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT market_listing_variants_listing_fk
    FOREIGN KEY(company_id,listing_id) REFERENCES market_listings(company_id,id) ON DELETE CASCADE,
  CONSTRAINT market_listing_variants_product_fk
    FOREIGN KEY(company_id,product_id) REFERENCES products(company_id,id) ON DELETE CASCADE,
  CONSTRAINT market_listing_variants_variant_fk
    FOREIGN KEY(company_id,product_id,variant_id) REFERENCES product_variants(company_id,product_id,id) ON DELETE CASCADE,
  CONSTRAINT market_listing_variants_price_check CHECK (public_price_gnf IS NULL OR public_price_gnf >= 0),
  CONSTRAINT market_listing_variants_one UNIQUE(company_id,variant_id)
);
CREATE INDEX IF NOT EXISTS market_listing_variants_public_idx
  ON market_listing_variants(company_id,listing_id,public_enabled);
ALTER TABLE market_order_items ADD COLUMN IF NOT EXISTS variant_id BIGINT;
CREATE INDEX IF NOT EXISTS market_order_items_variant_idx ON market_order_items(company_id,variant_id);
