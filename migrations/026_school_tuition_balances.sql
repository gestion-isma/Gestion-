-- Suivi des frais de scolarité par inscription.
ALTER TABLE school_enrollments
  ADD COLUMN IF NOT EXISTS amount_due NUMERIC(14,2) NOT NULL DEFAULT 0
  CHECK (amount_due >= 0);
