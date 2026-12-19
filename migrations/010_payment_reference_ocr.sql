-- Référence extraite automatiquement du justificatif de paiement (OCR côté navigateur).
ALTER TABLE platform_payments ADD COLUMN IF NOT EXISTS detected_reference TEXT;
