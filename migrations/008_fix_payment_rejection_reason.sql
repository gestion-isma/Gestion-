-- Correctif de compatibilité : certains déploiements antérieurs peuvent avoir
-- enregistré la migration 007 sans que cette colonne soit présente.
-- Ajout non destructif : les paiements existants sont conservés.
ALTER TABLE public.platform_payments
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
