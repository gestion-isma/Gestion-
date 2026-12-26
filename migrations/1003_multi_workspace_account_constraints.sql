-- Autoriser un compte personnel à posséder plusieurs espaces, sans partager les utilisateurs métier.
-- Les comptes existants restent liés à leur espace d'origine.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_email_key;
ALTER TABLE companies DROP CONSTRAINT IF EXISTS companies_email_key;

CREATE UNIQUE INDEX IF NOT EXISTS users_company_email_lower_uidx
  ON users (company_id, LOWER(email));

CREATE INDEX IF NOT EXISTS companies_email_lower_idx
  ON companies (LOWER(email));

CREATE UNIQUE INDEX IF NOT EXISTS personal_account_memberships_account_company_uidx
  ON personal_account_memberships (personal_account_id, company_id);

CREATE INDEX IF NOT EXISTS personal_accounts_active_email_idx
  ON personal_accounts (LOWER(email)) WHERE active = TRUE;
