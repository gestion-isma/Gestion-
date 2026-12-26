-- Associer les réceptions de stock à une variante précise sans réécrire les migrations appliquées.
ALTER TABLE stock_lots ADD COLUMN IF NOT EXISTS variant_id BIGINT REFERENCES product_variants(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS stock_lots_variant_idx ON stock_lots(company_id,variant_id) WHERE variant_id IS NOT NULL;
