-- Comptes clientèle MARKET, indépendants des espaces de gestion commerciale.
CREATE TABLE IF NOT EXISTS customer_accounts (
  id BIGSERIAL PRIMARY KEY,
  full_name TEXT NOT NULL CHECK (length(trim(full_name)) BETWEEN 2 AND 120),
  email TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS customer_accounts_email_lower_uidx ON customer_accounts(LOWER(email));
ALTER TABLE market_orders ADD COLUMN IF NOT EXISTS customer_account_id BIGINT REFERENCES customer_accounts(id) ON DELETE SET NULL;
ALTER TABLE market_service_requests ADD COLUMN IF NOT EXISTS customer_account_id BIGINT REFERENCES customer_accounts(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS market_orders_customer_idx ON market_orders(customer_account_id,created_at DESC) WHERE customer_account_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS market_service_requests_customer_idx ON market_service_requests(customer_account_id,created_at DESC) WHERE customer_account_id IS NOT NULL;
