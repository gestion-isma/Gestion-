-- Identité visuelle des vitrines publiques ISMAGLOBAL MARKET.
-- Migration additive : les vitrines existantes et leurs publications sont conservées.
ALTER TABLE company_storefronts ADD COLUMN IF NOT EXISTS logo_url TEXT;
ALTER TABLE company_storefronts ADD COLUMN IF NOT EXISTS cover_url TEXT;
