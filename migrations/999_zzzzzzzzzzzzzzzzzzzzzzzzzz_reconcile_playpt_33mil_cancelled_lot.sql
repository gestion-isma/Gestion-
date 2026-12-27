-- Réintégration historique des deux annulations qui avaient restauré products.stock
-- sans restaurer le lot d'origine. Ne modifie jamais products.stock.
DO $$
DECLARE
  target_lot stock_lots%ROWTYPE;
  quick_return NUMERIC(14,3);
  invoice_return NUMERIC(14,3);
  product_stock NUMERIC(14,3);
BEGIN
  SELECT *
    INTO target_lot
    FROM stock_lots
   WHERE id = 12
     AND company_id = 2
     AND product_id = 8
     AND reference = 'Liv-5658'
   FOR UPDATE;

  -- Les bases de test neuves ne contiennent pas les données de production.
  IF NOT FOUND THEN
    RAISE NOTICE 'Lot historique Liv-5658 absent : aucune correction de données à appliquer.';
    RETURN;
  END IF;

  SELECT stock::NUMERIC
    INTO product_stock
    FROM products
   WHERE id = 8 AND company_id = 2;

  IF product_stock IS DISTINCT FROM 850::NUMERIC THEN
    RAISE EXCEPTION 'Réconciliation Liv-5658 interrompue : stock produit inattendu (%).', product_stock;
  END IF;

  IF target_lot.quantity_received <> 1000 THEN
    RAISE EXCEPTION 'Réconciliation Liv-5658 interrompue : quantité reçue inattendue (%).', target_lot.quantity_received;
  END IF;

  IF target_lot.quantity_remaining = 850 THEN
    RAISE NOTICE 'Lot Liv-5658 déjà réconcilié ; aucune quantité ajoutée.';
    RETURN;
  ELSIF target_lot.quantity_remaining <> 735 THEN
    RAISE EXCEPTION 'Réconciliation Liv-5658 interrompue : quantité restante inattendue (%).', target_lot.quantity_remaining;
  END IF;

  SELECT COALESCE(SUM(slc.quantity), 0)
    INTO quick_return
    FROM sale_cancellations sc
    JOIN sale_lot_consumptions slc
      ON slc.company_id = sc.company_id
     AND slc.sale_type = sc.sale_type
     AND slc.sale_id = sc.sale_id
   WHERE sc.company_id = 2
     AND sc.sale_type = 'quick_sale'
     AND sc.sale_id = 9
     AND slc.product_id = 8
     AND slc.stock_lot_id = 12;

  SELECT COALESCE(SUM(slc.quantity), 0)
    INTO invoice_return
    FROM sale_cancellations sc
    JOIN sale_lot_consumptions slc
      ON slc.company_id = sc.company_id
     AND slc.sale_type = sc.sale_type
     AND slc.sale_id = sc.sale_id
   WHERE sc.company_id = 2
     AND sc.sale_type = 'invoice'
     AND sc.sale_id = 15
     AND slc.product_id = 8
     AND slc.stock_lot_id = 12;

  IF quick_return <> 10 OR invoice_return <> 105 THEN
    RAISE EXCEPTION 'Réconciliation Liv-5658 interrompue : annulations vérifiées différentes des quantités attendues (vente rapide %, facture %).', quick_return, invoice_return;
  END IF;

  IF EXISTS (
    SELECT 1 FROM stock_movements
     WHERE company_id = 2 AND product_id = 8
       AND note IN (
         'Réintégration historique annulation quick_sale #9 · lot Liv-5658 · correction 2026-12-27',
         'Réintégration historique annulation invoice #15 · lot Liv-5658 · correction 2026-12-27'
       )
  ) THEN
    RAISE EXCEPTION 'Réconciliation Liv-5658 interrompue : un mouvement de correction existe déjà alors que le lot affiche encore 735.';
  END IF;

  UPDATE stock_lots
     SET quantity_remaining = quantity_remaining + 115
   WHERE id = 12
     AND company_id = 2
     AND product_id = 8
     AND quantity_remaining = 735;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Réconciliation Liv-5658 interrompue : mise à jour du lot non effectuée.';
  END IF;

  INSERT INTO stock_movements
    (company_id, product_id, movement_type, quantity, note, created_by, unit_code, unit_factor)
  SELECT
    2,
    8,
    'return',
    SUM(slc.quantity),
    CASE sc.sale_type
      WHEN 'quick_sale' THEN 'Réintégration historique annulation quick_sale #9 · lot Liv-5658 · correction 2026-12-27'
      WHEN 'invoice' THEN 'Réintégration historique annulation invoice #15 · lot Liv-5658 · correction 2026-12-27'
    END,
    sc.cancelled_by,
    'Unité',
    1
  FROM sale_cancellations sc
  JOIN sale_lot_consumptions slc
    ON slc.company_id = sc.company_id
   AND slc.sale_type = sc.sale_type
   AND slc.sale_id = sc.sale_id
  WHERE sc.company_id = 2
    AND slc.product_id = 8
    AND slc.stock_lot_id = 12
    AND (
      (sc.sale_type = 'quick_sale' AND sc.sale_id = 9)
      OR (sc.sale_type = 'invoice' AND sc.sale_id = 15)
    )
  GROUP BY sc.sale_type, sc.sale_id, sc.cancelled_by;
END $$;
