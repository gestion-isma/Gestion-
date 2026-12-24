-- Empêche les doubles enregistrements lors des répétitions réseau ou des doubles clics.
CREATE TABLE IF NOT EXISTS financial_operation_requests (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  request_key TEXT NOT NULL,
  operation_type TEXT NOT NULL,
  request_fingerprint CHAR(64) NOT NULL,
  result JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(company_id, request_key)
);

CREATE INDEX IF NOT EXISTS financial_operation_requests_created_idx
  ON financial_operation_requests(created_at);
