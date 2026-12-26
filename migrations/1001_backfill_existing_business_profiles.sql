-- Complète le profil fonctionnel des entreprises déjà présentes avant l’ajout du multisectoriel.
UPDATE companies
SET business_config = jsonb_build_object(
  'modules',
  jsonb_build_array('products','stock','sales','invoices','customers','suppliers','purchases','expenses','cash','reports')
)
WHERE business_config IS NULL
   OR NOT (business_config ? 'modules')
   OR jsonb_typeof(business_config->'modules') <> 'array';
