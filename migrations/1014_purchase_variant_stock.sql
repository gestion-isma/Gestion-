ALTER TABLE purchase_items ADD COLUMN IF NOT EXISTS variant_id BIGINT;
CREATE INDEX IF NOT EXISTS purchase_items_company_variant_idx ON purchase_items(company_id,variant_id) WHERE variant_id IS NOT NULL;
