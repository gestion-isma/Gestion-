-- Fondation des comptes personnels ISMAGLOBAL et de leurs accès aux espaces.
-- Migration additive : les utilisateurs, mots de passe et entreprises existants sont conservés.
BEGIN;

CREATE TABLE IF NOT EXISTS personal_accounts (
  id BIGSERIAL PRIMARY KEY,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS personal_accounts_email_lower_uidx
  ON personal_accounts (LOWER(email));

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS personal_account_id BIGINT;

INSERT INTO personal_accounts (email, full_name, password_hash, active)
SELECT LOWER(BTRIM(u.email)), MAX(u.full_name), MAX(u.password_hash), BOOL_AND(u.active)
FROM users u
WHERE u.email IS NOT NULL AND BTRIM(u.email) <> ''
GROUP BY LOWER(BTRIM(u.email))
ON CONFLICT DO NOTHING;

UPDATE users u
SET personal_account_id = a.id
FROM personal_accounts a
WHERE u.personal_account_id IS NULL
  AND LOWER(BTRIM(u.email)) = LOWER(BTRIM(a.email));

ALTER TABLE users
  ADD CONSTRAINT users_personal_account_fk
  FOREIGN KEY (personal_account_id) REFERENCES personal_accounts(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS users_personal_account_idx
  ON users (personal_account_id);

CREATE TABLE IF NOT EXISTS personal_account_identities (
  id BIGSERIAL PRIMARY KEY,
  personal_account_id BIGINT NOT NULL REFERENCES personal_accounts(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  provider_subject TEXT NOT NULL,
  provider_email TEXT,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT personal_account_identities_provider_check CHECK (provider IN ('google')),
  CONSTRAINT personal_account_identities_provider_subject_unique UNIQUE (provider, provider_subject)
);

CREATE INDEX IF NOT EXISTS personal_account_identities_account_idx
  ON personal_account_identities (personal_account_id);

CREATE TABLE IF NOT EXISTS personal_account_memberships (
  id BIGSERIAL PRIMARY KEY,
  personal_account_id BIGINT NOT NULL REFERENCES personal_accounts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  membership_type TEXT NOT NULL DEFAULT 'owner',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT personal_account_memberships_type_check CHECK (membership_type IN ('owner','member')),
  CONSTRAINT personal_account_memberships_user_unique UNIQUE (user_id),
  CONSTRAINT personal_account_memberships_account_company_unique UNIQUE (personal_account_id, company_id)
);

INSERT INTO personal_account_memberships (personal_account_id, user_id, company_id, membership_type, active)
SELECT u.personal_account_id, u.id, u.company_id,
       CASE WHEN c.owner_user_id = u.id THEN 'owner' ELSE 'member' END,
       u.active
FROM users u
JOIN companies c ON c.id = u.company_id
WHERE u.personal_account_id IS NOT NULL
ON CONFLICT DO NOTHING;

CREATE INDEX IF NOT EXISTS personal_account_memberships_company_idx
  ON personal_account_memberships (company_id, active);
CREATE INDEX IF NOT EXISTS personal_account_memberships_account_idx
  ON personal_account_memberships (personal_account_id, active);

COMMIT;
