# ISMAGLOBAL — Votre gestion, notre vision globale.

Version source : 1.8.1 (mise à niveau additive depuis la version 1.8).

Plateforme web responsive de gestion commerciale multi-entreprises, basée sur Node.js 22, Express et PostgreSQL. Les fichiers du serveur et `package.json` sont à la racine du dépôt ; les fichiers du site sont dans `public/`.

## Fonctionnalités intégrées dans cette version

- Inscription libre des entreprises et création de leur compte administrateur.
- Administration centrale ISMAGLOBAL : création d’un espace entreprise, suivi des inscriptions, activation, suspension et désactivation.
- Connexion avec mots de passe hachés et sessions persistantes dans PostgreSQL.
- Cloisonnement des données métier par entreprise (`company_id`).
- Tableau de bord : ventes du jour, catalogue, stock et alertes.
- Catalogue produits : création, modification, suppression protégée, catégorie, référence, code-barres, seuil d’alerte et recherche.
- Facturation multi-articles, remises, paiements partiels, règlements complémentaires, déduction du stock et impression navigateur.
- Inventaire : ajustements positifs/négatifs avec motif et journal des mouvements.
- Clients : répertoire.
- Fournisseurs : répertoire, achats cumulés, avances, paiements et calcul du solde fournisseur.
- Achats et livraisons : entrée du stock, coût d’achat et dette restante.
- Dépenses et charges.
- Caisse : ouverture, entrées/sorties manuelles, solde théorique et clôture.
- Comptes d’équipe : création des rôles Administrateur, Gérant, Caissier, Vendeur, Magasinier et Comptable ; activation/suspension des comptes. Permissions par rôle personnalisables côté serveur et dans l’écran Équipe & accès.
- Rapports : ventes, encaissements, dépenses, achats, créances clients et valorisation du stock au coût d’achat.
- Paramètres de l’entreprise : identité commerciale, coordonnées, devise, préfixe de facture, logo par URL et pied de page. Les factures imprimées affichent la boutique comme identité principale et « Propulsé par ISMAGLOBAL » discrètement si activé.
- Journal d’audit de certaines opérations et installation PWA.

## Déploiement Render

- Root Directory : vide.
- Build Command : `npm install`.
- Start Command : `npm start`.
- Runtime Node : 22.x.

Variables d’environnement :

- `DATABASE_URL` : URL de la base PostgreSQL Render (ne jamais la publier).
- `NODE_ENV` : `production`.
- `SESSION_SECRET` : secret aléatoire long et privé.
- `ISMAGLOBAL_ADMIN_EMAIL` : adresse de connexion de l’administrateur central.
- `ISMAGLOBAL_ADMIN_PASSWORD` : mot de passe central (12 caractères minimum).
- `ISMAGLOBAL_ADMIN_NAME` : nom affiché (facultatif).

Sans les deux variables `ISMAGLOBAL_ADMIN_EMAIL` et `ISMAGLOBAL_ADMIN_PASSWORD`, l’inscription libre fonctionne, mais aucun compte central n’est créé. Ajouter ces variables dans Render puis redéployer pour initialiser le compte central. Le mot de passe est haché avant stockage.

Les tables et index sont créés automatiquement au démarrage avec des instructions idempotentes afin de conserver les données existantes. **Ne supprimez pas la base PostgreSQL.** La route `/health` vérifie la connexion à la base.

## Limites à connaître avant une exploitation réelle

Cette version ajoute les modules métier principaux mais n’est pas un logiciel comptable certifié. Les permissions par rôle peuvent être personnalisées depuis Équipe & accès. Les fonctions non couvertes par une permission dédiée restent protégées par les règles de rôle générales. Les rapports sont des agrégats de gestion, pas des états comptables ou fiscaux certifiés. La caisse rapproche les encaissements espèces et les mouvements manuels ; les rapprochements multi-modes de paiement, les sauvegardes/restaurations pilotées depuis l’interface, les exports Excel/PDF avancés, les tests de charge et un audit de sécurité indépendant restent à réaliser avant un usage critique. Effectuer des sauvegardes PostgreSQL avant toute mise à jour.


## ISMAGLOBAL — abonnements et tarification actuelle

- Toute nouvelle entreprise bénéficie d'un essai gratuit de 21 jours.
- Starter : 80 000 GNF pour 1 mois.
- Pro : 110 000 GNF pour 1 mois, 460 000 GNF pour 6 mois ou 600 000 GNF pour 12 mois.
- Les paiements sont déclarés par le client via Orange Money, puis vérifiés manuellement par l'administration centrale avant activation automatique.
- L'espace « Mon abonnement » affiche la formule, la durée, l'échéance et l'historique des paiements.
- Les anciennes variables GESTORA_ADMIN_EMAIL, GESTORA_ADMIN_PASSWORD et GESTORA_ADMIN_NAME restent acceptées comme alias pour préserver le déploiement existant.


## Nouveautés de la version 1.5

- Ajout du rôle Vendeur.
- Permissions configurables par rôle pour les opérations sensibles (catalogue, stock, ventes, paiements, achats, dépenses, caisse, rapports).
- Enrichissement des fiches produits : catégorie, code-barres et seuil individuel d’alerte.
- Personnalisation de l’identité documentaire : logo via URL, pied de page et affichage facultatif de la mention « Propulsé par ISMAGLOBAL ».
- Compatibilité avec les variables d’environnement ISMAGLOBAL_ADMIN_* et maintien des anciens noms GESTORA_ADMIN_* en alias.
- Migration 002 additive : aucune table ni donnée métier existante n’est supprimée.

## Mises à jour sans perte de données

Le schéma PostgreSQL est géré par des migrations SQL versionnées dans `migrations/`.

- Au démarrage, le serveur applique uniquement les migrations absentes de `schema_migrations`.
- Chaque migration est exécutée dans une transaction PostgreSQL et protégée par un verrou consultatif pour éviter deux exécutions simultanées.
- Une empreinte SHA-256 empêche de modifier une migration déjà appliquée. Pour une évolution, ajoutez un nouveau fichier, par exemple `002_add_orders.sql`; ne modifiez jamais une ancienne migration.
- Préférez des changements additifs et compatibles : ajouter tables, colonnes et index. Déployez le code qui les utilise. Ne supprimez les anciennes colonnes qu'après une période de vérification et une procédure séparée.
- Un déploiement GitHub/Render ne doit jamais supprimer ni recréer la base PostgreSQL.

### Procédure obligatoire avant chaque mise à jour

1. Créer une sauvegarde PostgreSQL depuis Render ou avec `npm run db:backup` depuis une machine qui possède `pg_dump` et `DATABASE_URL`.
2. Vérifier la réussite et conserver la sauvegarde hors de GitHub.
3. Tester le code et les migrations sur une base de test distincte, idéalement une copie récente anonymisée.
4. Vérifier les comptes, produits, ventes, factures, stocks et données de plusieurs entreprises.
5. Déployer et contrôler `/health`, les journaux Render et les principaux parcours métier.
6. En cas de problème applicatif, revenir au commit précédent. Ne restaurer la base qu'en dernier recours, après avoir évalué les nouvelles écritures.

### Sauvegardes

`npm run db:backup` crée une sauvegarde PostgreSQL au format custom dans `backups/`; ce dossier et les fichiers `.dump` sont exclus de Git. Configurer aussi les sauvegardes automatiques/PITR proposées par le plan PostgreSQL Render et vérifier dans le tableau de bord que cette option est réellement activée et connaître sa rétention. Les options dépendent du plan. Tester régulièrement une restauration sur une base séparée.

### Limites

Les migrations rendent les évolutions traçables, mais ne remplacent pas les sauvegardes. Une erreur applicative ou une migration destructive peut toujours endommager les données. Aucune sauvegarde Render ni aucun environnement staging ne sont activés automatiquement par ce code : ces réglages doivent être faits dans Render.


## Version 1.7.0 — Facturation et corbeille

- La création de facture utilise désormais un tableau de lignes : produit, quantité, prix de vente et total calculé.
- Aperçu du total net, du montant reçu et du solde restant.
- Le prix de vente est verrouillé pour les rôles non autorisés ; le serveur vérifie également la permission `invoices.price_override`.
- Ajout d’une corbeille multi-modules (factures, produits, clients, fournisseurs, achats et dépenses), avec restauration et suppression définitive protégée.
- L’archivage est réversible et conserve les historiques financiers ; les factures ayant reçu un paiement ne peuvent pas être supprimées définitivement.
- Nouvelle migration additive `004_corbeille_and_invoice_permissions.sql`. Ne modifiez pas les migrations déjà appliquées.
- Refonte visuelle des tableaux, formulaires, navigation, boutons et écrans de facturation, avec adaptation mobile.

Après mise à jour des fichiers dans GitHub, le déploiement automatique exécutera la migration 004 si le déploiement Render est configuré pour se lancer à chaque commit. La base existante n’est ni supprimée ni réinitialisée.


## Paramètres avancés (migration 005)
La migration `005_company_settings_suite.sql` ajoute les établissements, moyens de paiement, préférences/centre de notifications et l’historique des exports. Elle est appliquée automatiquement au démarrage par le mécanisme de migrations. Ne modifiez pas les migrations 001 à 004 déjà appliquées. Les paramètres avancés sont réservés aux administrateurs et gérants de l’entreprise ; l’administration centrale conserve ses routes dédiées.


## Version 1.8.1 — Menu des paramètres et langues

Les paramètres sont désormais organisés dans un menu vertical de rubriques, au lieu d’une rangée d’onglets. La rubrique « Langue et région » permet de choisir français, anglais, espagnol, portugais ou arabe, ainsi que le fuseau horaire. La préférence est enregistrée pour l’entreprise. Les principaux éléments de navigation, les titres de pages et les rubriques de paramètres sont traduits ; certains formulaires métier et messages restent encore en français.


## Abonnements et encaissement manuel (Guinée)

Le parcours d'abonnement utilise une validation manuelle Orange Money :

1. Chaque nouvelle entreprise bénéficie d'un essai gratuit de 21 jours.
2. Starter est proposé à 80 000 GNF pour 1 mois.
3. Pro est proposé à 110 000 GNF pour 1 mois, 460 000 GNF pour 6 mois ou 600 000 GNF pour 12 mois.
4. Le client effectue le dépôt Orange Money au numéro configuré, puis déclare la formule, la durée, son numéro expéditeur, la référence éventuelle et une preuve du dépôt.
5. La demande apparaît dans l'administration centrale. L'administrateur vérifie la réception réelle des fonds dans son portefeuille Orange Money avant de cliquer sur « Valider ».
6. Le serveur active automatiquement l'abonnement pour la durée payée et calcule l'échéance correspondante. Aucun code d'activation n'est demandé au client.

L'accès aux fonctions métier est bloqué après l'expiration de l'essai ou de la période payée, mais la page d'abonnement reste accessible pour effectuer le renouvellement.

### Configuration du numéro Orange Money

Dans Render > Environment, la variable `ISMAGLOBAL_ORANGE_MONEY_NUMBER` est facultative. Si elle n'est pas définie, l'application affiche `610497763`. Pour changer le numéro plus tard, définissez la variable avec le numéro marchand/encaisseur autorisé, puis redéployez.

**Limite volontaire de cette version :** aucun paiement n'est vérifié automatiquement par Orange Money, aucun SMS/e-mail n'est envoyé et aucune API de paiement n'est appelée. La validation est manuelle et doit intervenir uniquement après vérification réelle de la réception des fonds.

La migration `009_subscription_durations.sql` étend les durées autorisées pour les paiements sans supprimer ni modifier les paiements historiques. Elle est exécutée automatiquement au démarrage par le mécanisme de migrations déjà présent. Sauvegardez la base PostgreSQL avant le déploiement.

## Version 2.0.0 — ventes rapides et portail central séparé

Cette version ajoute :
- un module **Ventes rapides** (encaissement immédiat sans facture A4), avec contrôle du stock et mouvement de stock atomiques ;
- un **historique global** qui rassemble les ventes rapides et les factures ; les rapports, le tableau de bord et le solde de caisse incluent les ventes rapides ;
- un portail central indépendant à `/admin`, avec tableau de bord des entreprises et validation/refus des paiements ;
- le dépôt d'une preuve Orange Money (image ou PDF, 6 Mo maximum), conservée en base et accessible uniquement à l'administration centrale ;
- l'activation automatique de l'abonnement mensuel dès que l'administrateur confirme avoir reçu réellement le dépôt ; aucun code d'activation n'est demandé au client ;
- séparation des API : un administrateur central ne peut pas utiliser les API métier d'une boutique et un compte boutique ne peut pas appeler les API centrales.

### Déploiement sur Render
1. Remplacez les fichiers du dépôt GitHub par le contenu de cette version.
2. Conservez vos variables existantes `DATABASE_URL` et `SESSION_SECRET`.
3. Vérifiez les variables `ISMAGLOBAL_ADMIN_EMAIL` et `ISMAGLOBAL_ADMIN_PASSWORD` (mot de passe d'au moins 12 caractères). Elles créent ou reconnaissent le compte central au démarrage.
4. Facultatif : définissez `ISMAGLOBAL_ORANGE_MONEY_NUMBER` ; sinon le numéro configuré par défaut est `610497763`.
5. Au redémarrage, le serveur applique automatiquement la migration `007_quick_sales_and_payment_proofs.sql`. Ne supprimez pas les migrations déjà présentes.
6. L'espace des entreprises reste à `/` et le portail central est à `/admin`.

**Important :** la preuve de paiement n'est pas une confirmation bancaire. L'administrateur doit vérifier lui-même la réception réelle des fonds dans son portefeuille Orange Money avant de cliquer sur « Valider ».

## Paramètres, profil et suppressions

Les paramètres avancés sont propres à chaque entreprise : identité et documents, langue et fuseau horaire, établissements, moyens de paiement, notifications, sécurité, sauvegardes et abonnement.

Les règles opérationnelles disponibles permettent notamment d'exiger un client sur une facture, d'exiger un fournisseur sur un achat, de choisir le moyen de paiement proposé par défaut et de définir le seuil de stock faible proposé lors de la création d'un produit. Les contrôles client/fournisseur sont appliqués côté serveur.

Chaque utilisateur dispose d'un profil personnel distinct des coordonnées de l'entreprise. La suppression du profil ne supprime pas l'entreprise. La suppression de l'entreprise est une opération distincte réservée à son administrateur, avec revalidation du mot de passe et confirmation de l'export des données.

Les éléments archivés dans la corbeille peuvent être restaurés ou supprimés séparément. Les factures et achats qui portent une traçabilité comptable ou de stock ne sont pas effacés définitivement par ce mécanisme.
Le workflow GitHub Actions `.github/workflows/validate.yml` exécute `node --check` sur le serveur et le JavaScript de l’interface lors des mises à jour de la branche et des pull requests.
