ALTER TABLE companies ADD COLUMN IF NOT EXISTS next_product_code INTEGER NOT NULL DEFAULT 1;
ALTER TABLE products ADD COLUMN IF NOT EXISTS product_code TEXT;
WITH numbered AS (
 SELECT id, company_id, ROW_NUMBER() OVER (PARTITION BY company_id ORDER BY id) AS n
 FROM products WHERE product_code IS NULL OR product_code=''
)
UPDATE products p SET product_code=LPAD(numbered.n::text,3,'0')
FROM numbered WHERE p.id=numbered.id;
CREATE UNIQUE INDEX IF NOT EXISTS idx_products_company_product_code
 ON products(company_id,product_code) WHERE product_code IS NOT NULL;
UPDATE companies c SET next_product_code=COALESCE((
 SELECT MAX(NULLIF(p.product_code,'')::integer)+1
 FROM products p WHERE p.company_id=c.id AND p.product_code ~ '^[0-9]+$'
),1);
