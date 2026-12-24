-- Relie explicitement les factures aux fiches clients sans perdre l'historique existant.
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS customer_id BIGINT REFERENCES customers(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS invoices_company_customer_created_idx ON invoices(company_id,customer_id,created_at DESC);
-- Rattache automatiquement uniquement les anciens noms qui correspondent à une seule fiche client.
UPDATE invoices i
SET customer_id = c.id
FROM customers c
WHERE i.company_id = c.company_id
  AND i.customer_id IS NULL
  AND i.deleted_at IS NULL
  AND i.cancelled_at IS NULL
  AND LOWER(BTRIM(COALESCE(i.customer_name,''))) = LOWER(BTRIM(c.name))
  AND (SELECT COUNT(*) FROM customers c2
       WHERE c2.company_id = c.company_id
         AND c2.deleted_at IS NULL
         AND LOWER(BTRIM(c2.name)) = LOWER(BTRIM(c.name))) = 1;
