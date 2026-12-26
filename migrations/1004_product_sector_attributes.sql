-- Métadonnées métier des produits : extension additive, sans modification des stocks existants.
CREATE INDEX IF NOT EXISTS products_attributes_gin_idx ON products USING GIN (attributes);
