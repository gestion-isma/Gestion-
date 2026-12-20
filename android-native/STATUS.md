# ISMAGLOBAL Android — état du chantier natif

Dernière révision du code : branche `android-native-foundation`  
Application : `com.ismaglobal.app` — version `1.2.0` (versionCode 3)  
Architecture : Kotlin + Jetpack Compose, sans WebView.

## Architecture et sécurité

- Le backend HTTPS existant du site reste la source de vérité.
- L'application réutilise les comptes, entreprises, abonnements, rôles, permissions et données du site.
- Les sessions HTTP sont conservées par OkHttp ; les cookies persistés sont chiffrés AES-GCM avec une clé Android Keystore.
- Les autorisations et l'isolation multi-entreprises restent contrôlées par le serveur, jamais uniquement par l'interface.
- Le code Android est isolé sur `android-native-foundation`. La branche principale du site et la base de production n'ont pas été modifiées.
- Les APK CI sont des APK debug. Le workflow a initialisé et mis en cache une clé debug stable ; les compilations suivantes doivent la réutiliser pour éviter des signatures différentes. Cette clé ne doit jamais être utilisée pour une publication Play Store.

## Modules et parcours natifs présents

### Accès et compte
- Connexion et déconnexion avec les identifiants du site.
- Inscription d'une entreprise et de son propriétaire avec vérification par code e-mail.
- Mot de passe oublié et réinitialisation par code e-mail.
- Reprise de session et erreurs de connexion.

### Tableau de bord et commerce
- Tableau de bord réorganisé autour des indicateurs du site : chiffre d'affaires, ventes, produits, alertes et unités en stock.
- Catalogue produits : consultation, création, modification, suppression et ajustements de stock.
- Ventes rapides avec clé d'idempotence.
- Historique des ventes.
- Factures : création multi-articles, consultation, détail, paiements partiels et impression A4 / enregistrement PDF via le service d'impression Android.
- Clients et fournisseurs : répertoires, historique client, soldes et règlements fournisseurs.
- Achats et livraisons.
- Dépenses.
- Caisse : ouverture, mouvements, clôture, résumé et historique.
- Inventaire et journal des mouvements.
- Rapports jour, mois et année.

### Administration d'entreprise
- Équipe : consultation, création, suspension et réactivation des comptes employés.
- Permissions personnalisées des rôles opérationnels.
- Corbeille : consultation, restauration et suppression définitive protégée par mot de passe.
- Paramètres d'entreprise : identité, coordonnées, devise, préfixe de facture, logo, langue, fuseau horaire, taxe, règles de facturation et seuil de stock.
- Établissements : création et activation/désactivation.
- Moyens de paiement configurables.
- Préférences et centre de notifications ; génération des alertes de stock faible.
- Profil, ajout/retrait de photo de profil, changement de mot de passe, sessions actives et révocation des autres sessions.
- Suppression du compte personnel avec mot de passe et confirmation de l'adresse e-mail (les restrictions de propriété/dernier administrateur restent imposées par le serveur).
- Suppression de l'entreprise réservée au propriétaire, avec export confirmé, nom exact, mot de passe et confirmation supplémentaire.
- Apparence : sélecteurs natifs pour le thème automatique/clair/sombre, la couleur principale et l'échelle du texte ; couleur d'accent propagée aux composants Material et à l'élément actif du menu.
- Navigation : menu latéral défilant sur toute sa hauteur, accès Paramètres dans la barre supérieure et hub natif des réglages.
- Personnalisation : thème automatique/clair/sombre, couleurs, taille du texte, police serif/sans-serif, densité et compacité du menu appliqués dans le shell natif.
- Administration centrale : formulaire de création d'entreprise ajouté.

### Abonnement et plateforme
- Consultation de la formule, de l'état, de l'essai et de l'historique des paiements.
- Demande de renouvellement Orange Money avec numéro expéditeur, référence et justificatif image/PDF.
- Saisie du code d'activation.
- Administration centrale : indicateurs, entreprises, statut des entreprises, statut des abonnements, demandes de paiement, validation/refus et aperçu des justificatifs image.
- Gestion des administrateurs secondaires par le propriétaire principal de la plateforme.

### Données
- Synthèse des volumes par table.
- Export JSON des données de l'entreprise.
- Restauration JSON via l'API de fusion du serveur.
- Historique des sauvegardes et journal d'activité.

## Validation technique

- Plusieurs révisions intermédiaires ont été compilées avec succès par GitHub Actions.
- La révision comprenant la génération de facture A4 a également passé la compilation Android.
- La version 1.2.0 avec navigation défilante, hub de paramètres, préférences d'apparence et création d'entreprise centrale a passé la compilation GitHub Actions pour la révision `4256a793c0582ff44657e61378d4c3154b46ed7c`. Les ajouts de suppression de compte/entreprise et de photo de profil sont postérieurs et doivent encore passer une compilation propre avant toute livraison.
- Une compilation réussie ne remplace pas un test sur un appareil réel. Les parcours doivent encore être vérifiés sur Samsung A16 : inscription, connexion, changement de rôle, ventes, factures, impression, achats, caisse, notifications, restauration et reprise après redémarrage.

## Limites restantes et points à traiter

1. **Tests physiques :** aucune validation complète sur Samsung A16 n'a encore été réalisée depuis ce chantier.
2. **Signature de distribution :** il reste à créer une clé release dédiée et à générer un AAB signé. La clé debug stable n'est destinée qu'aux APK de test.
3. **Play Store :** publication non effectuée ; elle nécessite un compte Play Console, les éléments de fiche, les déclarations de confidentialité et les vérifications Google.
4. **Code-barres :** saisie et conservation du code-barres présentes via les produits ; lecture par caméra à ajouter si souhaitée.
5. **Partage de facture :** partage direct du PDF via le sélecteur Android ajouté ; le rendu natif doit encore être comparé au modèle web (coordonnées, pied de page, paramètres de marque, multi-pages).
6. **Justificatifs PDF de l'administration :** aperçu natif de la première page ajouté (limite de 12 Mo) ; tests de vrais fichiers, PDF multi-pages et fichiers corrompus encore nécessaires.
7. **Préférences :** le thème automatique/clair/sombre, l'accent, l'échelle du texte, la police serif/sans-serif, la densité compacte et la compacité du menu sont appliqués. Les familles de polices Android ne sont pas des copies exactes des polices web.
8. **Parité restante :** voir `ANDROID_FULL_PARITY_AUDIT.md` pour l'inventaire détaillé. Il reste notamment langue native complète, pagination et tests appareil.
9. **Rapports et fuseaux horaires :** les cartes principales sont présentes ; comparer toutes les formules et harmoniser le calcul « aujourd'hui » avec le fuseau horaire de l'entreprise.
10. **Stock multi-établissements et mode hors ligne :** ces fonctions ne sont pas disponibles dans le modèle backend actuel ; l'application ne doit pas inventer un fonctionnement local différent du site.

## Règles avant livraison

- Ne pas injecter de fausses données dans les comptes réels.
- Faire les tests fonctionnels avec une entreprise de test dédiée.
- Ne pas fusionner la branche Android dans la branche principale du site sans revue distincte.
- Ne pas livrer une APK uniquement parce qu'elle compile : vérifier les parcours critiques, l'installation, la signature et les mises à jour.


## Revue complémentaire du 20 décembre 2026
- Partage direct de facture PDF et aperçu de la première page des justificatifs PDF ajoutés.
- Logo de l'entreprise chargé dans l'écran Factures et inséré dans les documents PDF natifs.
- Dernière compilation CI réussie : run 104, commit `55e88bec5b69c5cb3bd28e51c16072dbc3299aca`; APK debug de 16 955 374 octets. Compilation seulement, pas une certification fonctionnelle.
- Écarts supplémentaires confirmés : traduction native complète fr/en/es/pt/ar et RTL arabe absents ; positions de défilement non restaurées ; certaines listes et filtres métier restent à comparer ; rendu PDF encore incomplet ; validation exhaustive des rapports/fuseaux horaires à faire.
- Plafonds serveur des historiques à traiter avec pagination ; ne jamais limiter artificiellement le catalogue produits.
- Tests physiques complets sur Samsung A16 toujours non réalisés.


## Revue du 20 décembre 2026 — corrections natives supplémentaires
- Recherche textuelle et filtre par type dans la corbeille.
- Recherche locale dans les historiques de ventes, factures, achats, dépenses et répertoires clients/fournisseurs.
- Guide d'utilisation détaillé et guide d'administration centrale enrichi.
- Mémorisation du dernier module visité par compte et entreprise, avec contrôle des pages selon le rôle.
- Ces modifications sont enregistrées sur `android-native-foundation` uniquement. La compilation CI de la dernière révision doit encore être confirmée ; aucune validation Samsung A16 n'est revendiquée.

## Correction du 20 décembre 2026 — navigation et identité visuelle
- Correction du tiroir de navigation Compose : le conteneur d'en-tête occupait auparavant toute la hauteur disponible avant le rendu des rubriques. L'en-tête, les rubriques et la déconnexion sont maintenant réunis dans une seule colonne défilante ; les entrées ne sont plus repoussées hors écran.
- Ajout d'icônes de rubrique dans le menu Android, en reprenant les symboles du menu du site.
- Palette native rapprochée des valeurs CSS du site : bleu principal #2563EB, fond de l'espace #F3F6FB, bleu nuit du menu #102A43.
- Ces corrections sont sur android-native-foundation uniquement. Elles ne modifient ni main, ni le site de production. Compilation CI et vérification sur appareil à confirmer pour cette révision.

## Adaptation du site vers Android — chantier en cours (20 décembre 2026)

Les dernières révisions rapprochent les parcours natifs des actions réellement disponibles dans le site :
- Tiroir de navigation corrigé : en-tête, rubriques et déconnexion partagent une colonne défilante ; les entrées ne sont plus poussées hors de l'écran.
- Hub des paramètres enrichi avec les 13 rubriques du site : profil, entreprise/documents, apparence, langue/région, utilisateurs/permissions, établissements, règles des modules, paiements, notifications, sécurité, sauvegardes/données, suppression définitive et abonnement ; les droits de visibilité restent contrôlés selon le rôle.
- Thème Material natif relié aux principaux tokens de `public/style.css` : couleurs de fond, texte, texte secondaire, surfaces et bordures, en plus de la palette d'accent personnalisable.
- Profil : adresse e-mail modifiable comme sur le site ; ajout de l'historique des activités de sécurité en plus du mot de passe et des sessions.
- Paramètres de paiement : édition native des libellés et instructions, pas seulement activation/désactivation des moyens.
- Inventaire : ajout du formulaire d'ajustement (+/- quantité et motif) qui manquait à l'écran Android, avec rechargement du journal.
- Équipe : affectation d'un établissement à la création d'un compte employé et accès direct à l'éditeur des permissions par rôle.
- Corbeille : actions d'archivage des clients, fournisseurs, achats et dépenses ; vidage global protégé par mot de passe et réservé au rôle autorisé.

### Validation et limites
- Ces adaptations restent sur `android-native-foundation`; `main` et le site de production ne sont pas modifiés.
- Les compilations automatiques des anciennes révisions ont rencontré ponctuellement une limitation Maven Central HTTP 429 (trop de requêtes), qui n'est pas une erreur de compilation Kotlin. Le workflow est maintenant configuré pour annuler les compilations remplacées et éviter leur concurrence.
- La compilation de la dernière révision et les tests fonctionnels des parcours doivent être confirmés avant de livrer un nouvel APK.
- Une vérification visuelle et fonctionnelle sur un appareil Android réel reste nécessaire ; elle n'est pas revendiquée ici.


## Correctif du panneau des paramètres — 20 décembre 2026
- Les rubriques du compte ouvrent maintenant directement la section ciblée : profil, apparence ou sécurité.
- Les rubriques de l'entreprise transmettent une section de destination précise et déplacent l'écran vers le bon groupe de réglages au lieu d'afficher systématiquement le début du formulaire.
- Correction du routage « Utilisateurs et permissions » : ouverture de l'éditeur des permissions par rôle, y compris depuis l'écran Équipe.
- Les retours des écrans de configuration permettent de revenir au panneau des paramètres.
- Refonte visuelle des entrées du panneau : cartes mieux hiérarchisées, icônes, accents bleu/orange, contraste et zones tactiles plus claires.
- Ces changements restent sur android-native-foundation. La compilation de cette révision et les essais sur appareil doivent encore être confirmés.
