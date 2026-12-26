-- Suivi unitaire des appareils électroniques par IMEI / numéro de série.
CREATE TABLE IF NOT EXISTS product_serials (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  product_id BIGINT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  variant_id BIGINT REFERENCES product_variants(id) ON DELETE SET NULL,
  serial_number TEXT NOT NULL,
  normalized_serial TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available','sold','retired')),
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sold_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(company_id, normalized_serial)
);
CREATE INDEX IF NOT EXISTS product_serials_product_status_idx
  ON product_serials(company_id, product_id, status, received_at DESC);
CREATE INDEX IF NOT EXISTS product_serials_variant_idx
  ON product_serials(company_id, variant_id) WHERE variant_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS sale_serials (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  sale_type TEXT NOT NULL CHECK (sale_type IN ('invoice','quick_sale')),
  sale_id BIGINT NOT NULL,
  product_id BIGINT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  serial_id BIGINT NOT NULL REFERENCES product_serials(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  returned_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS sale_serials_active_serial_idx
  ON sale_serials(company_id, serial_id) WHERE returned_at IS NULL;
CREATE INDEX IF NOT EXISTS sale_serials_sale_idx
  ON sale_serials(company_id, sale_type, sale_id);
