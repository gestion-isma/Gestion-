-- Autoriser un même compte utilisateur à posséder un espace dans chaque secteur.
-- Les données restent isolées par company_id.
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT conname FROM pg_constraint
    WHERE conrelid='users'::regclass AND contype='u'
      AND pg_get_constraintdef(oid) ILIKE '%(email)%'
  LOOP
    EXECUTE format('ALTER TABLE users DROP CONSTRAINT %I',r.conname);
  END LOOP;
  FOR r IN
    SELECT conname FROM pg_constraint
    WHERE conrelid='companies'::regclass AND contype='u'
      AND pg_get_constraintdef(oid) ILIKE '%(email)%'
  LOOP
    EXECUTE format('ALTER TABLE companies DROP CONSTRAINT %I',r.conname);
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS users_company_email_uq
  ON users(company_id, LOWER(email));
CREATE UNIQUE INDEX IF NOT EXISTS companies_owner_email_sector_uq
  ON companies(LOWER(email), sector_type);
