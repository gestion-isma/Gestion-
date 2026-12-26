-- Unit conversions: preserve commercial quantities while stock stays in base units.
ALTER TABLE invoice_items
  ADD COLUMN IF NOT EXISTS stock_quantity INTEGER,
  ADD COLUMN IF NOT EXISTS unit_code TEXT NOT NULL DEFAULT 'unit',
  ADD COLUMN IF NOT EXISTS unit_factor INTEGER NOT NULL DEFAULT 1;
UPDATE invoice_items SET stock_quantity=quantity WHERE stock_quantity IS NULL;

ALTER TABLE quick_sale_items
  ADD COLUMN IF NOT EXISTS stock_quantity INTEGER,
  ADD COLUMN IF NOT EXISTS unit_code TEXT NOT NULL DEFAULT 'unit',
  ADD COLUMN IF NOT EXISTS unit_factor INTEGER NOT NULL DEFAULT 1;
UPDATE quick_sale_items SET stock_quantity=quantity WHERE stock_quantity IS NULL;

ALTER TABLE stock_lots
  ADD COLUMN IF NOT EXISTS entered_quantity INTEGER,
  ADD COLUMN IF NOT EXISTS unit_code TEXT NOT NULL DEFAULT 'unit',
  ADD COLUMN IF NOT EXISTS unit_factor INTEGER NOT NULL DEFAULT 1;
UPDATE stock_lots SET entered_quantity=quantity_received WHERE entered_quantity IS NULL;

ALTER TABLE stock_movements
  ADD COLUMN IF NOT EXISTS entered_quantity INTEGER,
  ADD COLUMN IF NOT EXISTS unit_code TEXT NOT NULL DEFAULT 'unit',
  ADD COLUMN IF NOT EXISTS unit_factor INTEGER NOT NULL DEFAULT 1;

ALTER TABLE purchase_items
  ADD COLUMN IF NOT EXISTS unit_code TEXT NOT NULL DEFAULT 'unit',
  ADD COLUMN IF NOT EXISTS unit_factor INTEGER NOT NULL DEFAULT 1;
