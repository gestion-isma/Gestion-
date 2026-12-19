-- Photos de profil utilisateur pour les espaces multi-entreprises.
-- Les images sont optimisées côté navigateur puis validées côté serveur avant stockage.
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT;
