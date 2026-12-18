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
