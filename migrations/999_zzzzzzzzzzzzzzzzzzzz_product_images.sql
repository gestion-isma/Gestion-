-- Durable, tenant-isolated product photos. Existing product and stock data are untouched.
CREATE TABLE IF NOT EXISTS product_images (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  product_id BIGINT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/webp','image/jpeg','image/png')),
  image_data BYTEA NOT NULL,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_product_images_company_product
  ON product_images(company_id, product_id, is_primary DESC, id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_product_images_one_primary
  ON product_images(company_id, product_id) WHERE is_primary = TRUE;
