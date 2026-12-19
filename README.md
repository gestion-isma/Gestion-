# ISMAGLOBAL — Votre entreprise, votre gestion

**Version applicative : 2.1.0**  
Plateforme SaaS multi-entreprises de gestion commerciale, construite avec Node.js 22, Express et PostgreSQL.

ISMAGLOBAL est conçue pour permettre à une entreprise de créer son espace, gérer ses activités et ajouter des employés avec des rôles et permissions. Chaque entreprise possède un périmètre de données séparé.

## Fonctionnalités présentes

### Gestion commerciale
- Tableau de bord et indicateurs d'activité.
- Catalogue de produits, références, catégories, codes-barres et seuils d'alerte.
- Ventes rapides et facturation multi-articles.
- Paiements partiels et règlements complémentaires sur facture.
- Clients, fournisseurs, achats, livraisons, avances et soldes fournisseurs.
- Dépenses et charges.
- Inventaire et journal de mouvements de stock.
- Caisse : ouverture, entrées/sorties manuelles et clôture de session.
- Historique commercial, corbeille et restauration des éléments pris en charge.
- Rapports de gestion : ventes, encaissements, dépenses, achats, créances, stock et marge brute estimée.

### Gestion des comptes et des entreprises
- Inscription libre et création d'un espace entreprise.
- Administration centrale séparée à /admin.
- Utilisateurs avec les rôles Administrateur, Gérant, Caissier, Vendeur, Magasinier et Comptable.
- Permissions configurables pour les rôles opérationnels.
- Propriétaire principal de l'entreprise identifié séparément du rôle d'administration.
- Contrôle centralisé du statut et de l'abonnement avant l'accès aux API métier.
- Préférences personnelles d'apparence : thème clair/sombre/automatique, taille des écritures, couleurs, police et densité d'affichage.

### Paramètres et documents
- Profil personnel distinct des coordonnées de l'entreprise.
- Identité commerciale, coordonnées, logo, pied de page, devise et préfixe de facture.
- Langues principales disponibles : français, anglais, espagnol, portugais et arabe. Certaines pages, formulaires et notifications restent à traduire.
- Fuseau horaire configurable ; son application uniforme à tous les rapports et traitements reste à finaliser.
- Établissements, moyens de paiement, notifications et sécurité.
- Export JSON des données opérationnelles d'une entreprise, incluant les lignes de factures, d'achats et de ventes rapides.

## Abonnements actuels

Une seule formule est proposée : **Pro**.

| Durée | Prix |
|---|---:|
| 1 mois | 50 000 GNF |
| 6 mois | 280 000 GNF |
| 12 mois | 500 000 GNF |

- Période d'essai : 21 jours.
- Paiement en Guinée par dépôt Orange Money au numéro configuré.
- Le client déclare le paiement et peut joindre une preuve ; l'administration centrale vérifie la réception réelle des fonds avant validation.
- L'activation de l'abonnement se fait côté serveur après validation.
- Aucun paiement Orange Money n'est vérifié automatiquement dans cette version.
- Les anciennes formules et anciens tarifs peuvent encore apparaître dans les historiques de paiements hérités ; ils ne constituent plus l'offre commerciale actuelle.

## Architecture et sécurité

- Node.js 22, Express et PostgreSQL.
- Sessions conservées dans PostgreSQL.
- Mots de passe hachés avec bcrypt.
- Cloisonnement métier par identifiant d'entreprise, avec vérifications de permissions côté serveur.
- Contrôle centralisé du compte utilisateur, de l'état de l'entreprise et de l'abonnement pour les API métier.
- Propriétaire de l'entreprise distinct des employés qui ont le rôle Administrateur ou Gérant.
- Limitation des tentatives d'inscription et de connexion, enregistrée dans PostgreSQL.
- Ventes rapides idempotentes : une répétition réseau avec la même clé et le même contenu ne doit pas créer une deuxième vente.
- Mouvement d'ouverture et ajustements de stock traçables ; la modification de la fiche produit ne doit plus modifier le stock directement.
- Encaissements espèces rattachés à une session de caisse lorsque celle-ci est ouverte ; clôture protégée contre les opérations concurrentes.
- Migrations PostgreSQL versionnées, transactionnelles, protégées par verrou consultatif et contrôle SHA-256.
- Vérification syntaxique du serveur et du JavaScript navigateur avec npm run check, également exécutée avant le démarrage de l'application.

Ces protections constituent une base technique. Elles ne remplacent pas une campagne de tests fonctionnels et de sécurité indépendante.

## Limites connues — à ne pas confondre avec des fonctions terminées

ISMAGLOBAL n'est pas encore un logiciel comptable certifié et ne doit pas être présenté comme tel.

Les éléments suivants restent à construire ou à valider avant un déploiement commercial à grande échelle :

1. **Vérification réelle des adresses e-mail à l'inscription.** Le parcours OTP à six chiffres, valable 10 minutes, est implémenté : le compte et l'entreprise ne sont créés qu'après validation du code. Il reste à confirmer la configuration de Brevo (BREVO_API_KEY, EMAIL_FROM) et à réaliser un test réel de réception ; ces deux variables sont absentes des variables directement déclarées sur Render. Les éventuelles variables héritées d'un groupe Render restent à vérifier.
2. **Comptabilité et fiscalité.** Les paramètres de taxe sont stockés mais leur calcul n'est pas encore intégré à toute la chaîne de facturation, d'impression et de reporting. Les rapports actuels sont des indicateurs de gestion, pas des états comptables certifiés.
3. **Caisse complète.** Les paiements espèces des factures et ventes rapides sont rattachables à une session. Les règlements d'achats et les dépenses ne disposent pas encore d'un workflow complet de moyens de paiement et de rapprochement de caisse.
4. **Stocks multi-établissements.** Les établissements existent, mais le stock produit reste global à l'entreprise, pas ventilé par boutique, dépôt ou entrepôt.
5. **Cycle commercial avancé.** Devis, commandes, bons de livraison, retours, avoirs, remboursements et retours fournisseurs restent à développer.
6. **Suivi financier avancé.** Échéanciers, relances, balance âgée clients/fournisseurs, rapprochements bancaires, flux de trésorerie et états comptables restent à développer.
7. **Tests fonctionnels.** Les vérifications syntaxiques ne sont pas des tests d'isolation multi-tenant, de permissions, de stock concurrent, de paiement ou de restauration.
8. **Production.** Les sauvegardes automatiques PostgreSQL, la restauration testée, l'environnement de préproduction, la politique de rétention et le durcissement CSP/réseau doivent être vérifiés et configurés.
9. **Notifications et intégrations.** Les alertes visibles dans l'application ne signifient pas qu'un SMS ou e-mail a été envoyé. Aucune intégration automatique Orange Money n'est active.
10. **PWA et hors-ligne.** Le shell de l'application peut être mis en cache, mais les ventes, paiements, stocks et autres opérations métier ne sont pas disponibles hors connexion. Les icônes d'installation doivent encore être finalisées.

Consulter docs/AUDIT_ISMAGLOBAL.md pour le diagnostic et le plan priorisé.

## Déploiement sur Render

- Runtime : Node 22.
- Root Directory : vide.
- Build Command : npm install.
- Start Command : npm start.
- Endpoint de santé : /health.

Variables d'environnement principales :

| Variable | Usage |
|---|---|
| DATABASE_URL | URL de connexion PostgreSQL |
| NODE_ENV | production en production |
| SESSION_SECRET | Secret long et privé pour les sessions |
| ISMAGLOBAL_ADMIN_EMAIL | Adresse de l'administrateur central |
| ISMAGLOBAL_ADMIN_PASSWORD | Mot de passe central (12 caractères minimum) |
| ISMAGLOBAL_ADMIN_NAME | Nom affiché de l'administrateur central (facultatif) |
| ISMAGLOBAL_ORANGE_MONEY_NUMBER | Numéro de dépôt Orange Money ; valeur de repli actuelle : 610497763 |
| OTP_PEPPER | Secret privé utilisé pour hacher les codes OTP |
| BREVO_API_KEY | Clé Brevo pour l'envoi des e-mails transactionnels |
| EMAIL_FROM | Adresse d'expédition autorisée par Brevo |
| EMAIL_FROM_NAME | Nom d'expéditeur (facultatif) |

Les anciens noms GESTORA_ADMIN_EMAIL, GESTORA_ADMIN_PASSWORD et GESTORA_ADMIN_NAME sont conservés comme alias de compatibilité.

Ne jamais publier les secrets, URL de base de données, preuves de paiement ou données clients dans GitHub.

## Migrations et préservation des données

Les fichiers SQL de migrations/ sont appliqués automatiquement au démarrage :
- une migration déjà appliquée n'est pas exécutée de nouveau ;
- chaque migration est transactionnelle ;
- un verrou consultatif évite deux exécutions simultanées ;
- son empreinte SHA-256 empêche de modifier un fichier déjà appliqué ;
- une évolution doit créer un nouveau fichier numéroté, jamais réécrire une migration appliquée.

Ne jamais supprimer ou recréer la base de production pour résoudre un problème applicatif.

## Sauvegardes

- L'export JSON de l'espace entreprise sert à extraire et restaurer les données opérationnelles prises en charge. Il ne remplace pas une sauvegarde PostgreSQL complète.
- `npm run db:backup` produit un dump PostgreSQL avec pg_dump sur une machine où l'outil et DATABASE_URL sont disponibles.
- Sous Windows, installer les outils en ligne de commande PostgreSQL, ouvrir PowerShell, définir temporairement `$env:DATABASE_URL` avec l'URL **externe** de la base depuis Render, puis exécuter `.\scripts\backup-db.ps1`. Le script vérifie l'archive avec pg_restore et calcule son empreinte SHA-256.
- Une connexion externe nécessite une règle IP autorisée dans Render. Pour une sauvegarde ponctuelle, autoriser uniquement l'adresse publique actuelle du poste (`/32`), puis retirer cette règle après l'export. L'application hébergée dans la même région doit continuer à utiliser l'URL interne Render.
- Le dump généré par le script Windows n'est pas chiffré : le conserver sur un disque chiffré et dans un emplacement privé, puis en déposer une copie dans un stockage indépendant et sécurisé. Ne jamais transmettre DATABASE_URL ou le dump dans GitHub, un chat ou un groupe.
- Le plan Render Free ne fournit pas de sauvegardes gérées et la base gratuite expire après 30 jours. Conserver une copie hors de Render avant l'échéance.
- Tester régulièrement une restauration dans une base séparée avant de considérer la stratégie de sauvegarde fiable.

## Vérifications avant déploiement

~~~~bash
npm run check
~~~~

La validation GitHub Actions vérifie la syntaxe, l'isolation des relations PostgreSQL et plusieurs autorisations HTTP avec de vraies sessions de test. Elle ne couvre pas encore tous les scénarios métier, les règles comptables, la restauration complète ni la réception réelle des e-mails.

Avant toute ouverture commerciale : vérifier le plan et la rétention de PostgreSQL, une restauration, les rôles, les abonnements expirés, les flux de ventes/factures/caisse, et les accès de deux entreprises distinctes.
