ALTER TABLE expenses
  ADD COLUMN IF NOT EXISTS payment_method TEXT NOT NULL DEFAULT 'Espèces';

ALTER TABLE expenses
  ADD COLUMN IF NOT EXISTS cash_session_id BIGINT REFERENCES cash_sessions(id) ON DELETE SET NULL;

ALTER TABLE supplier_payments
  ADD COLUMN IF NOT EXISTS payment_method TEXT NOT NULL DEFAULT 'Espèces';

ALTER TABLE supplier_payments
  ADD COLUMN IF NOT EXISTS cash_session_id BIGINT REFERENCES cash_sessions(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS expenses_cash_session_idx
  ON expenses(company_id, cash_session_id);

CREATE INDEX IF NOT EXISTS supplier_payments_cash_session_idx
  ON supplier_payments(company_id, cash_session_id);
