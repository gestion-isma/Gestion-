# ISMAGLOBAL Android — plan de parité fonctionnelle

Objectif : reproduire dans l'application Android native le périmètre réellement disponible sur le site ISMAGLOBAL, sans créer de seconde base de données ni contourner les contrôles du serveur.

## Principes non négociables

- Même backend HTTPS, mêmes API, mêmes comptes, mêmes entreprises et mêmes données PostgreSQL que le site.
- Toutes les opérations métier restent autorisées/refusées par le serveur selon l'utilisateur, l'entreprise, le rôle, les permissions et l'abonnement.
- Aucun plafond artificiel sur le nombre de produits ou d'enregistrements métier.
- Une expiration d'abonnement ne supprime jamais les données. L'accès métier suit la règle d'expiration et de délai de grâce convenue.
- Aucun changement de schéma ou de donnée de production sans nécessité démontrée, sauvegarde vérifiée et autorisation.
- Les écrans ne sont considérés terminés que lorsque lecture, création, modification, suppression/restauration (si disponible), validations, erreurs et états de chargement ont été testés.

## Inventaire du site à couvrir

### Accès et accueil
- Inscription et vérification e-mail : POST /api/register, POST /api/register/verify
- Connexion/déconnexion/session : POST /api/login, POST /api/logout, GET /api/me
- Mot de passe oublié/réinitialisation : POST /api/password/forgot, POST /api/password/reset
- Tableau de bord : GET /api/dashboard

### Gestion commerciale
- Produits : GET/POST /api/products, PUT/DELETE /api/products/:id
- Ventes rapides : GET/POST /api/quick-sales
- Historique des ventes : GET /api/sales-history
- Factures : GET/POST /api/invoices, GET /api/invoices/:id, POST /api/invoices/:id/payments
- Clients : GET/POST /api/customers et GET /api/customers/:id/history
- Fournisseurs : GET/POST /api/suppliers, GET /api/suppliers/balances
- Achats : GET/POST /api/purchases, GET /api/purchases/:id
- Paiements fournisseurs : GET /api/supplier-payments, POST /api/supplier-payments
- Dépenses : GET/POST /api/expenses
- Inventaire : POST /api/stock/adjustments, GET /api/stock/movements
- Caisse : GET /api/cash/current, POST /api/cash/open, POST /api/cash/movements, GET /api/cash/summary, POST /api/cash/close, GET /api/cash/history
- Rapports : GET /api/reports

### Équipe et configuration
- Équipe : GET/POST /api/team, PATCH /api/team/:id
- Permissions : GET /api/team/permissions, PUT /api/team/permissions/:role
- Établissements : GET/POST /api/settings/locations, PATCH /api/settings/locations/:id
- Moyens de paiement : GET /api/settings/payment-methods, PUT /api/settings/payment-methods
- Paramètres entreprise : GET/PUT /api/settings, GET /api/settings/full
- Profil : GET/PATCH /api/profile, DELETE /api/profile
- Apparence : GET/PUT /api/appearance
- Notifications : GET/PUT /api/settings/notifications, POST /api/settings/notifications/refresh, POST /api/settings/notifications/:id/read
- Sécurité : GET /api/security/activity, POST /api/security/password, GET/DELETE /api/security/sessions
- Données : POST /api/data/export, POST /api/data/restore, GET /api/data/backups, GET /api/data/summary
- Corbeille : GET /api/trash, POST /api/trash/:type/:id/archive, POST /api/trash/:type/:id/restore, DELETE /api/trash/:type/:id, DELETE /api/trash

### Abonnement et administration centrale
- Abonnement entreprise : GET /api/subscription, GET /api/subscription/payments, POST /api/subscription/payment-requests, POST /api/subscription/redeem-code
- Administration centrale : /api/platform/* (administrateurs, entreprises, synthèse, paiements, preuves, approbation/rejet et abonnements).
- L'administration centrale doit être présentée uniquement aux comptes centraux autorisés ; ses actions doivent conserver les contrôles serveur dédiés.

## État réel du socle Android au départ

- Connexion et lecture de session.
- Tableau de bord.
- Consultation et recherche de produits.
- Le catalogue Android actuel est en lecture seule ; la création, l'édition, l'inventaire et les autres modules restent à implémenter.
- La session mobile est actuellement en mémoire et doit être remplacée par une conservation sécurisée avant une version de production.
- L'APK actuel est un prototype technique, pas une application complète.

## Ordre de réalisation

1. Socle commun : navigation native, gestion de session sécurisée, client API unique, erreurs réseau, chargement, actualisation, formatage GNF et contrôle d'accès visuel sans se substituer au serveur.
2. Produits et inventaire : CRUD complet, ajustements avec motif et journal des mouvements.
3. Ventes et facturation : vente rapide, historique, factures multi-articles et paiements complémentaires.
4. Clients, fournisseurs, achats, livraisons, avances et paiements.
5. Dépenses, caisse, clôture et historique.
6. Rapports et tableau de bord complet.
7. Équipe, rôles, permissions et établissements.
8. Paramètres, profil, apparence, notifications et sécurité.
9. Abonnement, renouvellement et parcours de paiement manuel.
10. Corbeille, export/restauration et administration centrale.
11. Tests de bout en bout, tests multi-entreprises et tests sur appareils Android avant signature de production.

## Critères de livraison

Un module n'est validé que si ses actions utilisent les vraies API, si les données se retrouvent identiquement sur le site et dans l'application, si les erreurs et permissions sont correctement gérées et si les tests pertinents passent. Une compilation APK réussie seule ne vaut pas validation fonctionnelle.
