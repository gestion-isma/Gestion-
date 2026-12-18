-- Empêche la création de plusieurs factures lors de la répétition d’une même requête.
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS idempotency_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS invoices_company_idempotency_unique
ON invoices(company_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
