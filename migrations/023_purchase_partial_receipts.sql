ALTER TABLE purchase_items
  ADD COLUMN IF NOT EXISTS quantity_received INTEGER NOT NULL DEFAULT 0;

ALTER TABLE purchase_items
  DROP CONSTRAINT IF EXISTS purchase_items_quantity_received_check;

ALTER TABLE purchase_items
  ADD CONSTRAINT purchase_items_quantity_received_check
  CHECK (quantity_received >= 0 AND quantity_received <= quantity);

CREATE TABLE IF NOT EXISTS purchase_receipt_requests (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  purchase_id BIGINT NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  request_key TEXT NOT NULL,
  result JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(company_id, request_key)
);

CREATE INDEX IF NOT EXISTS purchase_receipt_requests_purchase_idx
  ON purchase_receipt_requests(company_id, purchase_id);
