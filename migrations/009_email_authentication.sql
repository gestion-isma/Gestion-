-- Vérification des e-mails à l'inscription et récupération sécurisée du mot de passe.
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ;
UPDATE users SET email_verified_at = COALESCE(created_at, CURRENT_TIMESTAMP) WHERE email_verified_at IS NULL;
ALTER TABLE users ALTER COLUMN email_verified_at SET DEFAULT CURRENT_TIMESTAMP;

CREATE TABLE IF NOT EXISTS auth_email_codes (
  id BIGSERIAL PRIMARY KEY,
  email TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('register','reset')),
  code_hash CHAR(64) NOT NULL,
  payload JSONB,
  ip_address TEXT,
  attempts SMALLINT NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS auth_email_codes_email_purpose_idx
  ON auth_email_codes(email, purpose, created_at DESC);
CREATE INDEX IF NOT EXISTS auth_email_codes_ip_created_idx
  ON auth_email_codes(ip_address, created_at DESC);
CREATE INDEX IF NOT EXISTS auth_email_codes_expiry_idx
  ON auth_email_codes(expires_at) WHERE consumed_at IS NULL;
