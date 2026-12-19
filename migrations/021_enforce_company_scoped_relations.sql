-- Renforce l'isolation multi-entreprises au niveau PostgreSQL.
-- Les lignes enfants portent désormais company_id et ne peuvent plus référencer
-- un parent ou un produit appartenant à une autre entreprise.

ALTER TABLE invoice_items ADD COLUMN IF NOT EXISTS company_id INTEGER;
ALTER TABLE purchase_items ADD COLUMN IF NOT EXISTS company_id INTEGER;
ALTER TABLE quick_sale_items ADD COLUMN IF NOT EXISTS company_id INTEGER;

UPDATE invoice_items ii SET company_id=i.company_id FROM invoices i WHERE i.id=ii.invoice_id AND ii.company_id IS NULL;
UPDATE purchase_items pi SET company_id=p.company_id FROM purchases p WHERE p.id=pi.purchase_id AND pi.company_id IS NULL;
UPDATE quick_sale_items qi SET company_id=s.company_id FROM quick_sales s WHERE s.id=qi.sale_id AND qi.company_id IS NULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM invoice_items ii
    JOIN invoices i ON i.id=ii.invoice_id
    JOIN products p ON p.id=ii.product_id
    WHERE i.company_id<>p.company_id OR ii.company_id<>i.company_id
  ) THEN RAISE EXCEPTION 'Isolation invalide détectée dans invoice_items'; END IF;
  IF EXISTS (
    SELECT 1 FROM purchase_items pi
    JOIN purchases pu ON pu.id=pi.purchase_id
    JOIN products p ON p.id=pi.product_id
    WHERE pu.company_id<>p.company_id OR pi.company_id<>pu.company_id
  ) THEN RAISE EXCEPTION 'Isolation invalide détectée dans purchase_items'; END IF;
  IF EXISTS (
    SELECT 1 FROM quick_sale_items qi
    JOIN quick_sales qs ON qs.id=qi.sale_id
    JOIN products p ON p.id=qi.product_id
    WHERE qs.company_id<>p.company_id OR qi.company_id<>qs.company_id
  ) THEN RAISE EXCEPTION 'Isolation invalide détectée dans quick_sale_items'; END IF;
END $$;

ALTER TABLE invoice_items ALTER COLUMN company_id SET NOT NULL;
ALTER TABLE purchase_items ALTER COLUMN company_id SET NOT NULL;
ALTER TABLE quick_sale_items ALTER COLUMN company_id SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS invoices_id_company_uidx ON invoices(id,company_id);
CREATE UNIQUE INDEX IF NOT EXISTS products_id_company_uidx ON products(id,company_id);
CREATE UNIQUE INDEX IF NOT EXISTS purchases_id_company_uidx ON purchases(id,company_id);
CREATE UNIQUE INDEX IF NOT EXISTS quick_sales_id_company_uidx ON quick_sales(id,company_id);
CREATE UNIQUE INDEX IF NOT EXISTS suppliers_id_company_uidx ON suppliers(id,company_id);
CREATE UNIQUE INDEX IF NOT EXISTS cash_sessions_id_company_uidx ON cash_sessions(id,company_id);

CREATE INDEX IF NOT EXISTS invoice_items_company_invoice_idx ON invoice_items(company_id,invoice_id);
CREATE INDEX IF NOT EXISTS invoice_items_company_product_idx ON invoice_items(company_id,product_id);
CREATE INDEX IF NOT EXISTS purchase_items_company_purchase_idx ON purchase_items(company_id,purchase_id);
CREATE INDEX IF NOT EXISTS purchase_items_company_product_idx ON purchase_items(company_id,product_id);
CREATE INDEX IF NOT EXISTS quick_sale_items_company_sale_idx ON quick_sale_items(company_id,sale_id);
CREATE INDEX IF NOT EXISTS quick_sale_items_company_product_idx ON quick_sale_items(company_id,product_id);
CREATE INDEX IF NOT EXISTS invoice_payments_company_invoice_idx ON invoice_payments(company_id,invoice_id);
CREATE INDEX IF NOT EXISTS invoice_payments_company_cash_idx ON invoice_payments(company_id,cash_session_id);
CREATE INDEX IF NOT EXISTS supplier_payments_company_supplier_idx ON supplier_payments(company_id,supplier_id);
CREATE INDEX IF NOT EXISTS supplier_payments_company_purchase_idx ON supplier_payments(company_id,purchase_id);
CREATE INDEX IF NOT EXISTS stock_movements_company_product_idx ON stock_movements(company_id,product_id);
CREATE INDEX IF NOT EXISTS cash_movements_company_session_idx ON cash_movements(company_id,cash_session_id);
CREATE INDEX IF NOT EXISTS purchases_company_supplier_idx ON purchases(company_id,supplier_id);
CREATE INDEX IF NOT EXISTS quick_sales_company_cash_idx ON quick_sales(company_id,cash_session_id);

ALTER TABLE invoice_items
  ADD CONSTRAINT invoice_items_invoice_company_fk FOREIGN KEY(invoice_id,company_id)
  REFERENCES invoices(id,company_id) ON DELETE CASCADE,
  ADD CONSTRAINT invoice_items_product_company_fk FOREIGN KEY(product_id,company_id)
  REFERENCES products(id,company_id);

ALTER TABLE purchase_items
  ADD CONSTRAINT purchase_items_purchase_company_fk FOREIGN KEY(purchase_id,company_id)
  REFERENCES purchases(id,company_id) ON DELETE CASCADE,
  ADD CONSTRAINT purchase_items_product_company_fk FOREIGN KEY(product_id,company_id)
  REFERENCES products(id,company_id);

ALTER TABLE quick_sale_items
  ADD CONSTRAINT quick_sale_items_sale_company_fk FOREIGN KEY(sale_id,company_id)
  REFERENCES quick_sales(id,company_id) ON DELETE CASCADE,
  ADD CONSTRAINT quick_sale_items_product_company_fk FOREIGN KEY(product_id,company_id)
  REFERENCES products(id,company_id);

ALTER TABLE invoice_payments
  ADD CONSTRAINT invoice_payments_invoice_company_fk FOREIGN KEY(invoice_id,company_id)
  REFERENCES invoices(id,company_id) ON DELETE CASCADE,
  ADD CONSTRAINT invoice_payments_cash_company_fk FOREIGN KEY(cash_session_id,company_id)
  REFERENCES cash_sessions(id,company_id);

ALTER TABLE supplier_payments
  ADD CONSTRAINT supplier_payments_supplier_company_fk FOREIGN KEY(supplier_id,company_id)
  REFERENCES suppliers(id,company_id) ON DELETE CASCADE,
  ADD CONSTRAINT supplier_payments_purchase_company_fk FOREIGN KEY(purchase_id,company_id)
  REFERENCES purchases(id,company_id);

ALTER TABLE stock_movements
  ADD CONSTRAINT stock_movements_product_company_fk FOREIGN KEY(product_id,company_id)
  REFERENCES products(id,company_id) ON DELETE CASCADE;

ALTER TABLE cash_movements
  ADD CONSTRAINT cash_movements_session_company_fk FOREIGN KEY(cash_session_id,company_id)
  REFERENCES cash_sessions(id,company_id) ON DELETE CASCADE;

ALTER TABLE purchases
  ADD CONSTRAINT purchases_supplier_company_fk FOREIGN KEY(supplier_id,company_id)
  REFERENCES suppliers(id,company_id);

ALTER TABLE quick_sales
  ADD CONSTRAINT quick_sales_cash_company_fk FOREIGN KEY(cash_session_id,company_id)
  REFERENCES cash_sessions(id,company_id);
