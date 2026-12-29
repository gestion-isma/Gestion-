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
