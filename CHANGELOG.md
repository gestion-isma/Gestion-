# CHANGELOG ISMAGLOBAL

## Version 1.8 – paramètres avancés multi-entreprises
- Paramètres d’identité commerciale enrichis (langue, fuseau horaire, documents et devise).
- Gestion des établissements et affectation d’un utilisateur à un établissement.
- Configuration des moyens de paiement acceptés par entreprise.
- Préférences de notifications et centre d’alertes (stocks, ventes, paiements et connexions).
- Sécurité : changement de mot de passe, consultation et révocation des sessions, historique des activités.
- Export JSON des données d’entreprise et restauration fusionnée contrôlée, sans suppression des données existantes.
- Vue des informations d’abonnement et accès aux écrans de facturation existants.
- Nouvelle migration additive 005_company_settings_suite.sql.

## Version 1.7 – consolidation du projet
- Consolidation du socle PostgreSQL multi-entreprises avec les migrations 001 à 004.
- Facturation multi-articles, calcul des montants, paiements partiels et impression.
- Corbeille centralisée avec recherche, filtres, restauration et suppression définitive conditionnelle.
- Recherche transversale dans les rubriques de l'application.
- Navigation publique avec menu latéral, présentation des fonctionnalités, tarifs, FAQ et contact.
- Harmonisation visuelle et adaptation mobile.
- Conservation des scripts, paramètres Node et migrations précédentes.

Les changements de schéma sont additifs. Ne supprimez ni ne modifiez les migrations déjà appliquées.


Les établissements sont actuellement gérés comme unités organisationnelles avec affectation des utilisateurs ; le stock et les ventes restent encore consolidés au niveau de l’entreprise. Les notifications sont internes à l’application ; l’envoi d’e-mails/SMS et les passerelles de paiement ne sont pas activés sans fournisseurs et identifiants marchands. L’export JSON est une archive de données applicatives, distincte d’un dump PostgreSQL complet.

## Contrôles de livraison 1.8
- Syntaxe JavaScript contrôlée avec `node --check` pour le serveur, l'application et le service worker.
- JSON du manifeste npm validé et page HTML analysée.
- Les migrations historiques 001 à 004 sont conservées sans modification.
- La migration 005 n'a pas été exécutée sur la base PostgreSQL de production dans cet environnement ; son application sera faite automatiquement au prochain démarrage du service.


## Version 1.8.1 — Paramètres en menu et langues

- Remplacement de la rangée d’onglets de paramètres par un menu vertical de rubriques, avec couleurs distinctes et adaptation mobile.
- Ajout d’une rubrique dédiée « Langue et région » avec français, anglais, espagnol, portugais et arabe, ainsi que le choix du fuseau horaire.
- Enregistrement de la langue et du fuseau horaire dans les paramètres de l’entreprise existants.
- Traduction des principaux éléments de navigation, des titres de pages et des rubriques de paramètres ; prise en charge de l’orientation RTL pour l’arabe.
- Conservation des fonctions déjà présentes en 1.8 : établissements, moyens de paiement, notifications, sécurité, sessions, journal d’activité et export/restauration JSON.
- Cache PWA renouvelé pour forcer le chargement des nouveaux fichiers.

Limite : les formulaires métier détaillés et certains messages restent en français ; la traduction complète de chaque écran est une étape ultérieure.


## v1.9.0 — Abonnements Guinée et validation manuelle
- Essai gratuit de 21 jours.
- Deux formules mensuelles : Starter 80 000 GNF et Pro 110 000 GNF.
- Déclaration de dépôt Orange Money et validation manuelle depuis l'administration centrale.
- Génération de codes d'activation à usage unique, stockés sous forme hachée et expirant après 7 jours.
- Blocage des modules métier après expiration de l'essai ou de l'abonnement, tout en conservant l'accès à la page d'abonnement.
- Paiements en ligne/API non activés dans cette version.

## 2.0.0 — Ventes rapides et portail central autonome
- Ajout du module de ventes rapides sans facture A4, avec stock et caisse synchronisés.
- Historique commun réunissant ventes rapides et factures ; intégration au tableau de bord et aux rapports.
- Portail central indépendant sur `/admin`, authentification séparée par rôle et API réservées.
- Preuve Orange Money obligatoire (image/PDF) stockée en privé et accessible uniquement au portail central.
- Validation du paiement avec activation automatique de l'abonnement mensuel ; refus avec motif.
- Migration PostgreSQL `007_quick_sales_and_payment_proofs.sql` appliquée automatiquement au démarrage.
