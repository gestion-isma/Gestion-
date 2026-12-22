CREATE TABLE IF NOT EXISTS stock_lots (
 id BIGSERIAL PRIMARY KEY,
 company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 product_id BIGINT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
 purchase_id BIGINT NULL REFERENCES purchases(id) ON DELETE SET NULL,
 quantity_received NUMERIC(14,3) NOT NULL CHECK(quantity_received>0),
 quantity_remaining NUMERIC(14,3) NOT NULL CHECK(quantity_remaining>=0 AND quantity_remaining<=quantity_received),
 unit_cost NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(unit_cost>=0),
 received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 expires_at DATE NULL,
 reference TEXT NOT NULL DEFAULT '',
 created_by BIGINT NULL REFERENCES users(id) ON DELETE SET NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_stock_lots_company_product_expiry ON stock_lots(company_id,product_id,expires_at,received_at);
INSERT INTO stock_lots(company_id,product_id,quantity_received,quantity_remaining,unit_cost,received_at,reference)
SELECT p.company_id,p.id,p.stock,p.stock,p.purchase_price,COALESCE(p.created_at,NOW()),'Reprise du stock existant — expiration non renseignée'
FROM products p WHERE p.deleted_at IS NULL AND p.stock>0
AND NOT EXISTS(SELECT 1 FROM stock_lots l WHERE l.product_id=p.id AND l.company_id=p.company_id);
