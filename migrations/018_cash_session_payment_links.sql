-- ISMAGLOBAL 018 : rattacher chaque encaissement espèces à sa session de caisse.
-- Les mouvements historiques sont rattachés à la session ouverte au moment de l'opération, si elle est identifiable.

ALTER TABLE invoice_payments
  ADD COLUMN IF NOT EXISTS cash_session_id BIGINT REFERENCES cash_sessions(id) ON DELETE SET NULL;

ALTER TABLE quick_sales
  ADD COLUMN IF NOT EXISTS cash_session_id BIGINT REFERENCES cash_sessions(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS invoice_payments_cash_session_idx
  ON invoice_payments(cash_session_id)
  WHERE cash_session_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS quick_sales_cash_session_idx
  ON quick_sales(cash_session_id)
  WHERE cash_session_id IS NOT NULL;

UPDATE invoice_payments ip
SET cash_session_id = (
  SELECT cs.id
  FROM cash_sessions cs
  WHERE cs.company_id = ip.company_id
    AND cs.opened_at <= ip.created_at
    AND (cs.closed_at IS NULL OR cs.closed_at >= ip.created_at)
  ORDER BY cs.opened_at DESC, cs.id DESC
  LIMIT 1
)
WHERE ip.method = 'Espèces' AND ip.cash_session_id IS NULL;

UPDATE quick_sales qs
SET cash_session_id = (
  SELECT cs.id
  FROM cash_sessions cs
  WHERE cs.company_id = qs.company_id
    AND cs.opened_at <= qs.created_at
    AND (cs.closed_at IS NULL OR cs.closed_at >= qs.created_at)
  ORDER BY cs.opened_at DESC, cs.id DESC
  LIMIT 1
)
WHERE qs.payment_method = 'Espèces' AND qs.cash_session_id IS NULL;
