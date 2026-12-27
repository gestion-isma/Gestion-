# ISMAGLOBAL MARKET — fondations et architecture

## Décision produit
ISMAGLOBAL MARKET comprend deux niveaux complémentaires :
1. Une marketplace générale qui regroupe les articles publiés volontairement par les entreprises.
2. Une vitrine publique individuelle par entreprise, accessible par une adresse lisible (slug).

Le logiciel de gestion reste la source de vérité pour les produits, les variantes, les prix et les stocks. Les entreprises gardent leurs données privées et leurs commandes isolées.

## Fondations livrées dans cette branche
- Tables additives `company_storefronts` et `market_listings`.
- Vitrines désactivées par défaut.
- Publications en brouillon par défaut : aucune fiche produit existante n'est rendue publique automatiquement.
- Unicité entreprise/produit et clé étrangère composite pour empêcher qu'une publication associe le produit d'une autre entreprise.
- Prix public facultatif en GNF entier ; à défaut, l'API publique pourra reprendre le prix de vente courant du catalogue.
- Index ciblés pour les listes publiques.
- Aucun stock, produit, compte ou historique existant n'est modifié ou supprimé.

## Règles de publication
- L'administrateur de l'entreprise active sa vitrine et choisit son identifiant public.
- Seuls les produits explicitement publiés apparaissent dans MARKET.
- Un produit archivé/supprimé ou sans disponibilité ne doit pas être commandable.
- Les photos privées du catalogue ne doivent jamais devenir accessibles publiquement par simple connaissance de leur URL : une route publique dédiée devra vérifier l'existence d'une publication active.
- Les prix affichés sont en GNF entiers, sans décimales.
- Les variantes doivent exposer leurs options et disponibilités sans révéler les informations internes d'achat, marges ou fournisseurs.

## Commandes multi-entreprises
Un panier global peut contenir des articles de plusieurs boutiques, mais le serveur doit le scinder en une commande par entreprise. Chaque commande et ses lignes appartiennent à un seul tenant.
La création de commande doit être transactionnelle : revalider l'entreprise, la publication, le prix et la disponibilité au serveur ; verrouiller les lignes de stock pertinentes ; empêcher la vente au-delà du disponible ; créer les commandes et réservations de façon idempotente.
Aucun total, prix ou statut transmis par le navigateur ne doit être considéré comme fiable.

## Cycle de commande proposé
`pending` → `accepted` → `preparing` → `ready` → `completed`
États terminaux alternatifs : `refused`, `cancelled`, `expired`.
La politique de réservation, de décrément du stock, de remboursement et d'expiration doit être implémentée avec les mêmes services transactionnels que les ventes existantes, et testée avant activation. Ne pas décrémenter le stock deux fois lorsqu'une commande est convertie en vente.

## API et interface publique ajoutées dans cette branche
- GET /api/market/shops : annuaire des vitrines activées.
- GET /api/market/shops/:slug : fiche publique et produits disponibles d'une boutique.
- GET /api/market/listings : catalogue général avec recherche, secteur, ville et pagination.
- GET /api/market/listings/:listingId/image : photo principale, seulement si la publication est encore active.
- /market : première interface web responsive, accessible depuis la page publique ISMAGLOBAL.
- /market/manage : interface privée pour configurer la vitrine et choisir les produits à publier.
- API de gestion protégées par la permission market.manage et limitées à l'entreprise de la session.
- Les appels du navigateur public n'envoient pas les cookies de session de gestion.
- Contrôle statique ajouté à npm run check. Les tests d'exécution, SQL et parcours mobile restent à lancer avant fusion.

## Préparation à l'international
- La première version reste affichée en GNF pour le marché guinéen.
- Prévoir pour chaque entreprise un pays, une devise ISO 4217, une langue/locale, un fuseau horaire et des coordonnées normalisées.
- Stocker les montants dans la devise de la boutique, en unités mineures entières ; ne jamais additionner des devises différentes dans un panier multi-boutiques.
- Afficher la devise de chaque vendeur et proposer plus tard une conversion indicative sans modifier le montant contractuel.
- Prévoir l'internationalisation des textes, dates/nombres, indicatifs téléphoniques, règles fiscales, livraison et paiements par pays.
- Déployer progressivement : Guinée d'abord, puis pays voisins avec devise, paiement et logistique validés localement.

## Commandes : première étape de parcours client ajoutée
- Migration additive 1008 : commandes et lignes isolées par entreprise, clé de reprise et empreinte de requête.
- Le panier navigateur persiste localement et peut contenir plusieurs boutiques.
- Au paiement/validation du panier, le serveur regroupe les lignes et crée une commande distincte par entreprise dans une transaction unique.
- Les prix et stocks sont relus côté serveur ; le client ne transmet aucun prix faisant autorité.
- Le client reçoit un jeton aléatoire de suivi, stocké sous forme de hash en base.
- L'espace client peut suivre l'état de toutes les commandes avec ce jeton.
- L'entreprise voit uniquement ses propres demandes et peut marquer le client contacté ou refuser avec un motif.
- Le checkout est limité par adresse IP et les créations sont idempotentes.
- Aucune carte, aucun paiement et aucun stock ne sont débités à ce stade. Une demande reste en attente de confirmation de disponibilité par le commerçant.
- Les articles avec variantes actives ou suivi IMEI sont refusés au checkout tant que le sélecteur d'options et de numéros n'est pas développé.

## Étapes de réalisation
1. Fondations de données et règles de publication (ajoutées).
2. API de catalogue public, annuaire, vitrines, photos et première interface responsive (ajoutés, à tester).
3. Paramètres de vitrine et gestion des publications dans l'espace entreprise (première interface et API ajoutées, à tester).
4. Panier persistant, demandes multi-boutiques séparées, suivi client et boîte de réception commerçant (première version ajoutée, à tester).
5. Confirmation ferme, réservation de stock atomique, annulation et conversion en vente sans double décrément.
6. Variantes, lots/expiration, IMEI, comptes clients, notifications, livraison/retrait et paiements.
7. Tests d'isolation multi-entreprises, concurrence stock, idempotence, sécurité et parcours mobile.

## Conditions de mise en production
Ne pas activer les vitrines ni exposer des données avant les routes publiques, les contrôles d'accès, les tests d'isolation et les tests de stock. Cette branche n'est pas destinée à être déployée telle quelle en production.
