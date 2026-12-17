# Historique des versions

## 1.7.0 — Facturation professionnelle et corbeille
- Tableau de facturation multi-lignes avec calculs automatiques et aperçu du solde.
- Contrôle serveur de la modification du prix de vente.
- Corbeille pour factures, produits, clients, fournisseurs, achats et dépenses.
- Restauration et suppression définitive avec protections de l’historique comptable.
- Refonte du thème visuel et améliorations responsive.
- Migration additive 004 ; aucune migration antérieure modifiée.

# Journal des modifications — ISMAGLOBAL

## 1.5.0
- Ajout du rôle Vendeur.
- Ajout des permissions configurables par rôle et contrôles correspondants côté serveur.
- Protection des principales opérations de lecture et d'écriture par permission.
- Ajout de la catégorie, du code-barres et du seuil d'alerte individuel au catalogue produits.
- Ajout de la personnalisation du logo, du pied de page et de la mention de marque ISMAGLOBAL sur les factures imprimées.
- Prise en compte du préfixe de facture configuré.
- Ajout d'une estimation de marge brute aux rapports.
- Support des variables ISMAGLOBAL_ADMIN_* avec compatibilité des anciens noms GESTORA_ADMIN_*.
- Migration PostgreSQL 002 strictement additive.

Aucune migration existante n'a été modifiée et aucune suppression de table ou de donnée métier n'est prévue.


## 1.6.0 — Accueil public et ventes renforcées
- Ajout d’une page d’accueil publique avec navigation Fonctionnalités, Tarification, FAQ et Contact.
- Ajout des coordonnées de contact du fondateur et d’un emplacement réservé à ses photos.
- Amélioration de la présentation de la création de vente et verrouillage du formulaire pendant l’enregistrement.
- Ajout d’une clé d’idempotence en base pour empêcher la création répétée d’une facture lors de la répétition de la même requête.
- Migration additive 003 : aucune suppression de table ni de donnée existante.
