-- Sécurise les encaissements scolaires contre les doublons et dépassements de frais.
ALTER TABLE school_fee_payments
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS school_fee_payments_company_request_uidx
  ON school_fee_payments(company_id,idempotency_key)
  WHERE idempotency_key IS NOT NULL;
