-- ISMAGLOBAL 019 : une seule demande d'abonnement en attente par entreprise.
-- Empêche les doubles demandes lors de requêtes simultanées ou de doubles clics.
CREATE UNIQUE INDEX IF NOT EXISTS platform_payments_one_pending_per_company_uq
  ON platform_payments(company_id)
  WHERE status = 'pending';
