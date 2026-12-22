-- Photo facultative de l’établissement, distincte du logo utilisé sur les documents.
ALTER TABLE company_settings ADD COLUMN IF NOT EXISTS company_photo_url TEXT;
