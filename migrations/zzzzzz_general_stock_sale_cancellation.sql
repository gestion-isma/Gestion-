-- Les annulations réintègrent le stock général, sans créer de nouveau lot ni mouvement.
-- Les lots créés par l’ancienne logique d’annulation sont retirés : leur quantité restante
-- est déjà comprise dans products.stock et devient donc du stock général.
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
