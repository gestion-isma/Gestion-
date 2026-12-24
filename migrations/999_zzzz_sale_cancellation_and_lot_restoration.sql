-- Annulation traçable des ventes et restitution exacte des lots de stock.
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS cancelled_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS cancellation_reason TEXT;
ALTER TABLE quick_sales ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
ALTER TABLE quick_sales ADD COLUMN IF NOT EXISTS cancelled_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE quick_sales ADD COLUMN IF NOT EXISTS cancellation_reason TEXT;
CREATE TABLE IF NOT EXISTS sale_lot_consumptions (
 id BIGSERIAL PRIMARY KEY, company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 sale_type TEXT NOT NULL CHECK(sale_type IN ('invoice','quick_sale')), sale_id BIGINT NOT NULL,
 product_id BIGINT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
 stock_lot_id BIGINT NOT NULL REFERENCES stock_lots(id) ON DELETE RESTRICT,
 quantity NUMERIC(14,3) NOT NULL CHECK(quantity>0), unit_cost NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(unit_cost>=0),
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS sale_lot_consumptions_sale_idx ON sale_lot_consumptions(company_id,sale_type,sale_id,product_id);
CREATE TABLE IF NOT EXISTS sale_cancellations (
 id BIGSERIAL PRIMARY KEY, company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 sale_type TEXT NOT NULL CHECK(sale_type IN ('invoice','quick_sale')), sale_id BIGINT NOT NULL,
 reason TEXT NOT NULL, cancelled_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
 cash_refund_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(cash_refund_amount>=0),
 external_refund_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(external_refund_amount>=0),
 refund_details JSONB NOT NULL DEFAULT '[]'::jsonb, cash_session_id BIGINT REFERENCES cash_sessions(id) ON DELETE SET NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(company_id,sale_type,sale_id)
);
CREATE INDEX IF NOT EXISTS sale_cancellations_company_created_idx ON sale_cancellations(company_id,created_at DESC);
