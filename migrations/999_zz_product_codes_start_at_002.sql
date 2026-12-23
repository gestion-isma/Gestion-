ALTER TABLE companies
  ALTER COLUMN next_product_code SET DEFAULT 2;

UPDATE companies
SET next_product_code = GREATEST(COALESCE(next_product_code, 1), 2);
