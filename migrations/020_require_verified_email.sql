-- Les nouvelles inscriptions doivent prouver la maîtrise de l'adresse e-mail.
-- Les comptes existants conservent leur date de vérification.
ALTER TABLE users ALTER COLUMN email_verified_at DROP DEFAULT;
