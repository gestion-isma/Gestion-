-- Follow-up additions after the immutable base unit-conversion migration.
ALTER TABLE purchase_items
  ADD COLUMN IF NOT EXISTS unit_code TEXT NOT NULL DEFAULT 'unit',
  ADD COLUMN IF NOT EXISTS unit_factor INTEGER NOT NULL DEFAULT 1;

-- Persist readable labels for legacy records and for operations without a selected unit.
UPDATE invoice_items SET unit_code='Unité' WHERE unit_code='unit';
UPDATE quick_sale_items SET unit_code='Unité' WHERE unit_code='unit';
UPDATE stock_lots SET unit_code='Unité' WHERE unit_code='unit';
UPDATE stock_movements SET unit_code='Unité' WHERE unit_code='unit';
UPDATE purchase_items SET unit_code='Unité' WHERE unit_code='unit';

ALTER TABLE invoice_items ALTER COLUMN unit_code SET DEFAULT 'Unité';
ALTER TABLE quick_sale_items ALTER COLUMN unit_code SET DEFAULT 'Unité';
ALTER TABLE stock_lots ALTER COLUMN unit_code SET DEFAULT 'Unité';
ALTER TABLE stock_movements ALTER COLUMN unit_code SET DEFAULT 'Unité';
ALTER TABLE purchase_items ALTER COLUMN unit_code SET DEFAULT 'Unité';
