# Architecture multisectorielle ISMAGLOBAL

## Principe
ISMAGLOBAL reste une plateforme unique avec une identité, une authentification, un système d'abonnement et une administration centrale. Chaque espace entreprise est associé à un secteur (commerce, scolaire, immobilier ou pharmacie). Les données métier restent cloisonnées par company_id.

## Compatibilité
- Les entreprises déjà existantes reçoivent automatiquement le secteur commerce.
- Les tables commerciales et leurs données ne sont ni renommées ni supprimées.
- Les nouvelles tables sont ajoutées par migration PostgreSQL versionnée.
- Les relations entre objets métier utilisent des clés étrangères composites incluant company_id afin d'empêcher les références croisées entre entreprises.

## Domaines préparés dans la migration 022
- Scolaire : classes, élèves, inscriptions annuelles et paiements de frais.
- Immobilier : biens, contrats de location et paiements de loyers.
- Pharmacie : lots, dates de péremption et journal des mouvements de lots, en réutilisant le catalogue produits existant.

## Étapes suivantes avant toute mise en production
1. Ajouter le choix du secteur dans le parcours de création d'espace, avec validation serveur.
2. Construire les API métier avec autorisations par secteur et par entreprise.
3. Ajouter les écrans web adaptés à chaque domaine.
4. Ajouter les tests d'isolation inter-entreprises et les tests fonctionnels de chaque parcours.
5. Adapter l'application Android à la navigation multisectorielle.
6. Vérifier les migrations sur une base de test et faire une sauvegarde avant toute mise en production.

## Limites actuelles
La migration crée le socle de données uniquement. Elle ne signifie pas que les écrans, API, règles de facturation scolaire, calcul des échéances immobilières ou délivrance pharmaceutique sont déjà opérationnels. Les lots pharmaceutiques devront être reliés aux ventes et au stock dans une étape dédiée, avec une stratégie FIFO/FEFO validée avant usage réel.
