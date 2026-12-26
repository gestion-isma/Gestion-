ALTER TABLE stock_lots ADD COLUMN IF NOT EXISTS batch_number TEXT NOT NULL DEFAULT '';
ALTER TABLE stock_lots ADD COLUMN IF NOT EXISTS manufactured_at DATE;
CREATE INDEX IF NOT EXISTS idx_stock_lots_company_batch ON stock_lots(company_id,batch_number) WHERE batch_number<>'';
