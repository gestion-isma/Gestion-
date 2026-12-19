-- ISMAGLOBAL : une formule Pro unique pour toutes les entreprises.
-- Les historiques de paiement sont conservés ; seuls les abonnements des entreprises sont normalisés.
UPDATE companies
SET plan = 'pro',
    subscription_price_gnf = CASE
      WHEN subscription_status <> 'active' THEN subscription_price_gnf
      WHEN billing_cycle = 'semiannual' THEN 280000
      WHEN billing_cycle = 'yearly' THEN 500000
      ELSE 50000
    END
WHERE plan <> 'platform';
