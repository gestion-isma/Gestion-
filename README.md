# GESTORA

Plateforme web de gestion commerciale multi-entreprises.

## Fonctionnalités de cette première version
- Création d'un espace entreprise et connexion par e-mail/mot de passe.
- Mots de passe hachés avec bcrypt.
- Séparation des données par entreprise.
- Sessions persistées dans PostgreSQL.
- Tableau de bord.
- Gestion simple des produits et du stock.
- Création de factures avec plusieurs lignes et prix de vente modifiable.
- Déduction du stock à la validation d'une vente.
- Liste des factures récentes.
- Interface responsive, installable comme PWA (manifest + service worker).

## Lancer en local
1. Installer Node.js 22.
2. Créer une base PostgreSQL et définir `DATABASE_URL`.
3. Définir `SESSION_SECRET` avec une longue valeur secrète.
4. Exécuter `npm install`.
5. Exécuter `npm start`.
6. Ouvrir `http://localhost:3000`.

## Déploiement sur Render
- Type : Web Service
- Runtime : Node
- Build Command : `npm install`
- Start Command : `npm start`
- Branch : `main`

Dans **Environment**, ajouter :
- `DATABASE_URL` : Internal Database URL de la base PostgreSQL Render.
- `NODE_ENV` : `production`.
- `SESSION_SECRET` : longue chaîne aléatoire privée.

Le serveur crée automatiquement les tables PostgreSQL au premier démarrage. Utiliser de préférence la même région Render pour le Web Service et PostgreSQL.

## Important
Cette version PostgreSQL crée une base neuve. Elle ne convertit pas automatiquement les anciennes données d'une base SQLite locale. Si des ventes ou comptes ont déjà été saisis dans SQLite, il faut organiser leur import avant d'utiliser la nouvelle base.

Ceci reste une première version fonctionnelle, pas encore un logiciel comptable certifié ni un produit prêt pour une exploitation commerciale à grande échelle. Il faudra notamment ajouter les fonctions d'employés et permissions, validation d'e-mail, récupération de mot de passe, limitation des tentatives de connexion, sauvegardes automatisées, journal d'audit, TVA, paiements partiels, fournisseurs, achats, livraisons et dépenses.
