-- Ajoute une échéance facultative aux factures. Les anciennes factures restent sans échéance.
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS due_date DATE;
