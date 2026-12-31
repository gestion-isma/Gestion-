\set company_id 1
\set product_id 1
\set operation random(1, 100)
SELECT capacity_apply_stock(
  :company_id,
  :product_id,
  'load-' || :client_id || '-' || :random,
  CASE WHEN :operation <= 70 THEN -1 WHEN :operation <= 95 THEN 10 ELSE 1 END
);
