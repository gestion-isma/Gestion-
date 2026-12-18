-- Abonnements Guinée : essai de 21 jours, deux tarifs et validation manuelle Orange Money.
ALTER TABLE platform_payments
  ADD COLUMN IF NOT EXISTS sender_phone TEXT,
  ADD COLUMN IF NOT EXISTS payment_note TEXT;

-- Les entreprises encore en essai bénéficient de la durée convenue de 21 jours.
UPDATE companies
SET trial_ends_at = created_at + INTERVAL '21 days'
WHERE plan <> 'platform' AND subscription_status = 'trialing';

-- Normalise les anciens codes de formules vers les deux offres actuellement proposées.
UPDATE companies SET plan='starter' WHERE plan='free';
UPDATE companies SET plan='pro' WHERE plan IN ('business','enterprise','professional');
UPDATE companies SET billing_cycle='monthly', subscription_price_gnf=CASE WHEN plan='starter' THEN 80000 WHEN plan='pro' THEN 110000 ELSE 0 END
WHERE plan <> 'platform' AND subscription_status='active';

CREATE TABLE IF NOT EXISTS subscription_activation_codes (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  payment_id BIGINT NOT NULL UNIQUE REFERENCES platform_payments(id) ON DELETE CASCADE,
  plan_code TEXT NOT NULL CHECK (plan_code IN ('starter','pro')),
  code_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  redeemed_at TIMESTAMPTZ,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS subscription_codes_company_idx ON subscription_activation_codes(company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS platform_payments_status_idx ON platform_payments(status, created_at DESC);
