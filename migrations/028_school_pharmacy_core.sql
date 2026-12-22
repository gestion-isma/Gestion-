-- Métadonnées pharmaceutiques complémentaires. Les lots et mouvements existent déjà
-- dans la fondation multi-secteurs (022) et restent liés aux produits de la même entreprise.
CREATE TABLE IF NOT EXISTS pharmacy_product_details (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL,
  active_ingredient TEXT NOT NULL DEFAULT '',
  dosage TEXT NOT NULL DEFAULT '',
  form TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  barcode TEXT NOT NULL DEFAULT '',
  min_stock INTEGER NOT NULL DEFAULT 0 CHECK(min_stock >= 0),
  prescription_required BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive','recalled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(product_id, company_id),
  FOREIGN KEY(product_id, company_id) REFERENCES products(id, company_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS pharmacy_product_details_company_status_idx
  ON pharmacy_product_details(company_id,status);
