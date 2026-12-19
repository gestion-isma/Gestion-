-- ISMAGLOBAL 017 : vérification du contenu associé aux clés d’idempotence des ventes rapides.
ALTER TABLE quick_sales
  ADD COLUMN IF NOT EXISTS request_fingerprint TEXT;
