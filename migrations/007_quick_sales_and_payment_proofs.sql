-- Ventes rapides indépendantes des factures et preuves privées Orange Money.
CREATE TABLE IF NOT EXISTS quick_sales (
 id BIGSERIAL PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 total NUMERIC(14,2) NOT NULL CHECK(total>0), paid NUMERIC(14,2) NOT NULL CHECK(paid>=0),
 payment_method TEXT NOT NULL DEFAULT 'Espèces', created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS quick_sale_items (
 id BIGSERIAL PRIMARY KEY, sale_id BIGINT NOT NULL REFERENCES quick_sales(id) ON DELETE CASCADE,
 product_id INTEGER NOT NULL REFERENCES products(id), product_name TEXT NOT NULL,
 quantity DOUBLE PRECISION NOT NULL CHECK(quantity>0), unit_price DOUBLE PRECISION NOT NULL CHECK(unit_price>=0), purchase_price DOUBLE PRECISION NOT NULL DEFAULT 0, line_total NUMERIC(14,2) NOT NULL
);
ALTER TABLE platform_payments ADD COLUMN IF NOT EXISTS proof_data TEXT;
ALTER TABLE platform_payments ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
CREATE INDEX IF NOT EXISTS quick_sales_company_date_idx ON quick_sales(company_id,created_at DESC);
