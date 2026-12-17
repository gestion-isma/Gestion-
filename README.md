# GESTORA — Votre entreprise, votre gestion.

Plateforme web responsive de gestion commerciale multi-entreprises, basée sur Node.js, Express et PostgreSQL. Le dépôt est organisé pour être déployé directement à sa racine sur Render : `server.js`, `package.json` et `public/`.

## Inclus dans cette version reconstruite

- Inscription libre d'une entreprise avec création du compte administrateur.
- Connexion sécurisée avec mots de passe hachés (bcrypt) et sessions persistées dans PostgreSQL.
- Isolation des données par `company_id` sur les opérations métier.
- Administration centrale GESTORA : liste des entreprises, indicateurs et actions activer/suspendre/désactiver.
- Création du compte central au démarrage avec variables d'environnement privées.
- Catalogue produits, modification et suppression protégée si le produit figure dans une facture.
- Factures multi-produits, remises, paiement partiel, contrôle de stock et déduction transactionnelle.
- Enregistrement des mouvements de stock générés par les ventes.
- Tables de base pour clients, fournisseurs, dépenses et journal d'audit ; API initiales pour clients, fournisseurs, dépenses et consultation du journal.
- Interface mobile responsive et installation PWA.
- Route de contrôle `/health`.

## Configuration locale

Prérequis : Node.js 22 et PostgreSQL.

1. Créer une base PostgreSQL.
2. Définir `DATABASE_URL`.
3. Définir `SESSION_SECRET` avec une longue chaîne aléatoire privée.
4. Facultatif mais recommandé : définir `GESTORA_ADMIN_EMAIL`, `GESTORA_ADMIN_PASSWORD` (12 caractères minimum) et `GESTORA_ADMIN_NAME` pour créer l'administrateur central.
5. Exécuter `npm install`, puis `npm start`.
6. Ouvrir `http://localhost:3000`.

Si les variables `GESTORA_ADMIN_EMAIL` et `GESTORA_ADMIN_PASSWORD` ne sont pas renseignées, les inscriptions libres fonctionnent, mais le compte d'administration centrale ne sera pas créé. Pour le créer, renseigner les deux variables dans Render puis redéployer. Le mot de passe n'est pas stocké en clair : seul son hash est enregistré.

## Déploiement Render

Créer ou conserver un Web Service Node relié au dépôt GitHub. Paramètres :

- **Root Directory :** laisser vide (la racine du dépôt contient directement `server.js` et `package.json`).
- **Build Command :** `npm install`
- **Start Command :** `npm start`
- **Runtime :** Node
- **Node :** 22.x (défini dans `package.json` et `.node-version`).

Dans **Environment**, configurer :

- `DATABASE_URL` = Internal Database URL de la base PostgreSQL Render (si base et service sont dans la même région).
- `NODE_ENV` = `production`.
- `SESSION_SECRET` = secret long, aléatoire et privé.
- `GESTORA_ADMIN_EMAIL` = adresse e-mail réservée à l'administrateur central.
- `GESTORA_ADMIN_PASSWORD` = mot de passe fort de 12 caractères minimum.
- `GESTORA_ADMIN_NAME` = nom affiché (facultatif).

Les tables sont créées automatiquement au démarrage. Les modifications de schéma utilisent des instructions idempotentes `IF NOT EXISTS` pour préserver les données existantes. Ne supprimez pas votre base PostgreSQL pour déployer cette version.

## Vérifications avant exploitation réelle

Cette livraison constitue une base reconstruite et une première tranche fonctionnelle. Elle ne doit pas encore être considérée comme un logiciel de gestion complet ni comme un logiciel comptable certifié. Les modules à développer/valider ensuite comprennent notamment la gestion des employés et permissions fines, les achats et livraisons fournisseurs, les paiements clients/fournisseurs et leurs soldes, les clôtures de caisse, les inventaires manuels, les rapports détaillés, les factures imprimables/PDF, les sauvegardes/restaurations et les tests de sécurité approfondis. Prévoir des sauvegardes PostgreSQL avant toute utilisation en production.
