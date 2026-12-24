-- Les annulations réintègrent les quantités dans le stock général du produit.
-- Nettoyage des doublons créés par l'ancienne logique d'annulation.
-- Les quantités de ces lots sont déjà comprises dans products.stock : on ne modifie donc pas ce stock.
ALTER TABLE sale_lot_consumptions
  ALTER COLUMN stock_lot_id DROP NOT NULL;
ALTER TABLE sale_lot_consumptions
  DROP CONSTRAINT IF EXISTS sale_lot_consumptions_stock_lot_id_fkey;
ALTER TABLE sale_lot_consumptions
  ADD CONSTRAINT sale_lot_consumptions_stock_lot_id_fkey
  FOREIGN KEY (stock_lot_id) REFERENCES stock_lots(id) ON DELETE SET NULL;

DELETE FROM stock_lots
WHERE reference LIKE 'Annulation facture %'
   OR reference LIKE 'Annulation vente rapide #%';

DELETE FROM stock_movements
WHERE movement_type='sale_reversal';
