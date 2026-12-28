-- Autorise les entreprises à accepter explicitement les commandes et demandes de service MARKET.
-- Cette étape ne crée ni vente, ni paiement, ni mouvement de stock.
ALTER TABLE market_orders DROP CONSTRAINT IF EXISTS market_orders_status_check;
ALTER TABLE market_orders ADD CONSTRAINT market_orders_status_check
  CHECK (status IN ('pending','accepted','contacted','declined','cancelled','completed'));

ALTER TABLE market_service_requests DROP CONSTRAINT IF EXISTS market_service_requests_status_check;
ALTER TABLE market_service_requests ADD CONSTRAINT market_service_requests_status_check
  CHECK (status IN ('pending','accepted','contacted','quoted','declined','completed'));
