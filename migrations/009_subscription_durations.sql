-- Ajoute la durée semestrielle sans modifier les paiements déjà enregistrés.
ALTER TABLE platform_payments
  DROP CONSTRAINT IF EXISTS platform_payments_billing_cycle_check;

ALTER TABLE platform_payments
  ADD CONSTRAINT platform_payments_billing_cycle_check
  CHECK (billing_cycle IN ('monthly','semiannual','yearly'));
