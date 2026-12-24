CREATE TABLE IF NOT EXISTS stock_operation_requests (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  request_key TEXT NOT NULL,
  operation_type TEXT NOT NULL CHECK (operation_type IN ('receipt','adjustment')),
  request_fingerprint CHAR(64) NOT NULL,
  result JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(company_id, request_key)
);

CREATE INDEX IF NOT EXISTS stock_operation_requests_created_idx
  ON stock_operation_requests(created_at);
