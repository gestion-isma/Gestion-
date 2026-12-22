-- Historique des délivrances et lignes de vente pharmaceutiques.
CREATE TABLE IF NOT EXISTS pharmacy_sales (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  receipt_no TEXT NOT NULL,
  customer_name TEXT NOT NULL DEFAULT '',
  prescription_reference TEXT,
  total NUMERIC(14,2) NOT NULL CHECK(total >= 0),
  paid NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(paid >= 0 AND paid <= total),
  payment_method TEXT NOT NULL DEFAULT 'Espèces',
  created_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(id,company_id),
  UNIQUE(company_id,receipt_no),
  FOREIGN KEY(created_by,company_id) REFERENCES users(id,company_id) ON DELETE SET NULL (created_by)
);
CREATE TABLE IF NOT EXISTS pharmacy_sale_items (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  sale_id BIGINT NOT NULL,
  product_id INTEGER NOT NULL,
  batch_id BIGINT NOT NULL,
  product_name TEXT NOT NULL,
  quantity NUMERIC(14,3) NOT NULL CHECK(quantity > 0),
  unit_price NUMERIC(14,2) NOT NULL CHECK(unit_price >= 0),
  purchase_price NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(purchase_price >= 0),
  line_total NUMERIC(14,2) NOT NULL CHECK(line_total >= 0),
  FOREIGN KEY(sale_id,company_id) REFERENCES pharmacy_sales(id,company_id) ON DELETE CASCADE,
  FOREIGN KEY(product_id,company_id) REFERENCES products(id,company_id),
  FOREIGN KEY(batch_id,company_id) REFERENCES pharmacy_batches(id,company_id)
);
CREATE INDEX IF NOT EXISTS pharmacy_sales_company_date_idx ON pharmacy_sales(company_id,created_at DESC);
CREATE INDEX IF NOT EXISTS pharmacy_sale_items_company_sale_idx ON pharmacy_sale_items(company_id,sale_id);
