-- ISMAGLOBAL 016 : ownership, anti-abus d’authentification et traçabilité commerciale.
-- Migration additive : aucune donnée métier existante n'est supprimée.

ALTER TABLE companies
  ADD COLUMN IF NOT EXISTS owner_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS companies_owner_user_idx
  ON companies(owner_user_id)
  WHERE owner_user_id IS NOT NULL;

-- Pour les espaces déjà créés, le premier administrateur actif est retenu comme propriétaire initial.
UPDATE companies c
SET owner_user_id = (
  SELECT u.id
  FROM users u
  WHERE u.company_id = c.id
    AND u.role = 'Administrateur'
  ORDER BY u.created_at ASC, u.id ASC
  LIMIT 1
)
WHERE c.owner_user_id IS NULL
  AND c.plan <> 'platform';

-- La vente rapide devient idempotente : un double clic ou une répétition réseau ne crée pas deux ventes.
ALTER TABLE quick_sales
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS quick_sales_company_idempotency_uq
  ON quick_sales(company_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- Limitation distribuée des tentatives de connexion et d'inscription, partagée entre instances serveur.
CREATE TABLE IF NOT EXISTS auth_rate_limits (
  key_hash TEXT PRIMARY KEY,
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS auth_rate_limits_updated_idx
  ON auth_rate_limits(updated_at);

-- Consigne l'état du stock existant comme point de départ du journal détaillé.
INSERT INTO stock_movements(company_id, product_id, movement_type, quantity, note, created_at)
SELECT p.company_id, p.id, 'opening_balance', p.stock,
       'Solde d’ouverture consigné lors de l’activation du journal de stock', NOW()
FROM products p
WHERE p.deleted_at IS NULL
  AND p.stock <> 0
  AND NOT EXISTS (
    SELECT 1
    FROM stock_movements sm
    WHERE sm.company_id = p.company_id
      AND sm.product_id = p.id
      AND sm.movement_type = 'opening_balance'
      AND sm.note = 'Solde d’ouverture consigné lors de l’activation du journal de stock'
  );
