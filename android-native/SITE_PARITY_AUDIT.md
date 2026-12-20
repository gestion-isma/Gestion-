# ISMAGLOBAL Android — audit de référence du site

Date de l'audit : 20 décembre 2026  
Branche de travail : `android-native-foundation`  
Référence fonctionnelle et visuelle : branche `main`, `public/index.html`, `public/app.js`, `public/style.css` et routes de `server.js`.

## Décision d'architecture

L'application doit être une application Android native Jetpack Compose. Elle ne doit ni embarquer le site dans une WebView, ni créer une base de données métier parallèle. Le backend HTTPS existant reste l'unique source de vérité : mêmes utilisateurs, entreprises, abonnements, rôles, permissions et enregistrements. Les autorisations et l'isolation des entreprises sont toujours vérifiées côté serveur.

## Identité visuelle à reprendre

- Couleur principale de marque : bleu nuit `#10243d` / `#142b45`.
- Bleu d'action : `#2563eb`.
- Fond général du site : `#f5f7fb`.
- Cartes : blanc, bordures discrètes `#e7ecf2`, coins arrondis, ombres légères.
- Logo complet : `public/images/ismaglobal-logo.svg`.
- Symbole : `public/images/ismaglobal-mark.svg`; icônes d'application : `public/images/ismaglobal-icon-192.png` et `ismaglobal-icon-512.png`.
- Ton rédactionnel français, libellés métier du site et montants en GNF.
- Adapter les tableaux du bureau en listes/cartes mobiles lisibles, sans supprimer les colonnes ou actions métier.

## Navigation exacte de l'espace professionnel web

Ordre observé dans la barre latérale du site :

1. Tableau de bord
2. Produits & stocks
3. Inventaire & mouvements
4. Ventes rapides
5. Facturier
6. Corbeille
7. Clients
8. Fournisseurs
9. Achats & livraisons
10. Dépenses
11. Gestion de caisse
12. Équipe & accès
13. Rapports
14. Guide d'utilisation
15. Administration centrale — uniquement pour les comptes plateforme autorisés.

Les paramètres de l'entreprise s'ouvrent depuis l'action dédiée de la barre supérieure. Le profil personnel et les préférences d'apparence sont distincts des paramètres de l'entreprise. Les rôles et permissions du compte déterminent les éléments visibles, mais la visibilité de l'interface ne remplace jamais les contrôles API.

## Référence du tableau de bord web

- Barre supérieure avec bouton de menu, titre de page, accès aux paramètres et indicateur de sécurité.
- Accueil avec salutation, date du jour et texte de situation de l'entreprise.
- Quatre indicateurs : chiffre d'affaires du jour, nombre de produits, unités en stock et alertes de stock.
- Accès rapides : ajouter un produit et créer une facture.
- Carte d'accueil / aide contextuelle.

L'écran Android doit présenter ces mêmes informations issues de l'API, dans une composition native adaptée à la largeur du téléphone. Aucun chiffre fictif ne doit être affiché en production.

## Périmètre fonctionnel à parité

### Accès et compte
Inscription, vérification e-mail, connexion, restauration de session, déconnexion, mot de passe oublié et réinitialisation.

### Opérations
Catalogue produits (création, lecture, modification, suppression), inventaire et mouvements, ventes multi-articles, historique, factures et paiements complémentaires, clients et historique client, fournisseurs et soldes, achats et détails, livraisons, avances et paiements fournisseurs, dépenses, caisse (ouverture, mouvements, clôture et historique), rapports.

### Administration de l'entreprise
Équipe, rôles et permissions, établissements, paramètres d'entreprise, identité et coordonnées, devise, moyens de paiement, profil personnel, apparence, notifications, sécurité et sessions.

### Données et abonnement
Corbeille (archiver, restaurer, suppression définitive selon les règles du serveur), export, sauvegarde/restauration lorsque les API le permettent, résumé des données, consultation d'abonnement, historique et demandes de paiement, saisie de code d'activation.

### Administration centrale
Administration des comptes plateforme, entreprises, synthèse, paiements et preuves, approbation/rejet et gestion des abonnements. Écrans et actions accessibles exclusivement aux comptes plateforme autorisés par le serveur.

## Écart constaté dans le prototype Android actuel

Le prototype possède plusieurs écrans métier et une session chiffrée, mais sa page d'accueil empile des boutons d'accès dans une longue colonne. Il n'a pas la structure de navigation du site. Les sections Inventaire, Corbeille, Guide, Paramètres d'entreprise, Notifications, Données, Abonnement et Administration centrale ne sont pas encore couvertes comme des parcours Android complets. Plusieurs écrans existants n'ont pas encore la totalité des opérations du site.

Cette version ne doit donc pas être présentée comme une application à parité.

## Ordre de réalisation et critères de validation

1. Refaire le shell Compose : identité, barre supérieure, navigation native cohérente avec le menu du site, état de navigation et règles d'accès.
2. Consolider le client API commun : erreurs HTTP structurées, états réseau, reprise de session, annulation et prévention des doubles soumissions.
3. Terminer chaque module métier en s'appuyant sur les routes réelles et les contrats de réponses du serveur.
4. Ajouter les paramètres, le compte, les notifications, la sécurité, l'abonnement et les parcours centraux autorisés.
5. Vérifier pagination et absence de plafonds artificiels sur les historiques.
6. Tester les parcours complets sur appareil Android, notamment Samsung A16 : connexion, changement de module, création/modification, validations, erreurs réseau, reprise après fermeture, rôles et séparation multi-entreprises.
7. Produire une version release signée et un AAB seulement après validation fonctionnelle et tests de non-régression.

## Sécurité et intégrité

- Ne jamais stocker les mots de passe en clair.
- Ne jamais contourner les permissions serveur par un simple masquage de bouton.
- Ne jamais mélanger les données de deux entreprises.
- Ne jamais supprimer les données métier lors de l'expiration d'un abonnement.
- Ne pas modifier la branche de production, les migrations ou les données de production dans le cadre du travail Android sans autorisation explicite.
- Toute action destructive doit être explicitement confirmée et respecter les règles de corbeille du serveur.
