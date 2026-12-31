\set company_id 1
\set product_id 1
\set operation random(1, 100)
\set request_key :client_id
\set request_suffix random(1, 1000000000)
SELECT capacity_apply_stock(
  :company_id,
  :product_id,
  'load-' || :client_id || '-' || :request_suffix,
  CASE WHEN :operation <= 70 THEN -1 WHEN :operation <= 95 THEN 10 ELSE 1 END
);
