-- Préférences opérationnelles appliquées aux modules de facturation, achats et stock.
ALTER TABLE company_settings
  ADD COLUMN IF NOT EXISTS require_customer_on_invoice BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS require_supplier_on_purchase BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS default_invoice_payment_method TEXT NOT NULL DEFAULT 'Espèces',
  ADD COLUMN IF NOT EXISTS default_min_stock NUMERIC(14,3) NOT NULL DEFAULT 5;
