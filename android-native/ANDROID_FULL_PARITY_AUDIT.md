# ISMAGLOBAL Android — audit approfondi de parité
Date : 20 décembre 2026
Branche : `android-native-foundation`
Référence : site `main` (`public/index.html`, `public/app.js`, `public/style.css`, `server.js`)
Version Android en cours : 1.2.0 (versionCode 3)

## Conclusion
La compilation APK ne suffit pas à démontrer la parité fonctionnelle. La comparaison directe du HTML, du JavaScript, des routes serveur et du code Compose révèle des écarts. Cette branche reste un chantier de parité et ne doit pas être présentée comme une reproduction exhaustive tant que les points ci-dessous ne sont pas clos et testés.

## Corrections engagées dans cette révision
- Menu latéral rendu défilant sur toute sa hauteur ; l'espace du bas ne bloque plus les entrées qui suivent.
- Action « Paramètres » ajoutée à la barre supérieure et entrée dédiée dans la navigation.
- Hub de paramètres ajouté pour retrouver profil/sécurité/apparence, abonnement, paramètres entreprise, permissions, sauvegardes et administration centrale selon le rôle.
- Sélecteurs d'apparence natifs pour thème automatique/clair/sombre, couleurs, taille du texte, police, densité et compacité du menu.
- Thème/couleur d'accent propagés à Material 3 et à l'élément sélectionné du menu.
- Densité compacte, police serif/sans-serif et espacement compact du menu appliqués dans le shell natif.
- Défaut de sauvegarde corrigé : le moyen de paiement par défaut choisi n'est plus écrasé par l'ancienne valeur du serveur.
- Formulaire de création d'entreprise ajouté à l'administration centrale Android, conformément à `POST /api/platform/companies`.

## Inventaire de parité

| Domaine du site | État Android constaté | Action de clôture |
|---|---|---|
| Inscription, vérification e-mail, connexion, mot de passe oublié/réinitialisation | Présent | Tester les parcours complets et les erreurs |
| Tableau de bord et indicateurs | Présent | Comparer chaque chiffre et les dates avec le site |
| Produits, création/modification/suppression, ajustement de stock | Présent | Tester validations, permissions, valeurs décimales et concurrence |
| Inventaire et journal des mouvements | Présent | Tester motifs, mouvements et cohérence après vente/achat |
| Ventes rapides et historique | Présent | Tester idempotence, double clic, stock insuffisant et réseau interrompu |
| Factures multi-articles, paiements partiels, historique | Présent | Comparer les règles métier, arrondis et statuts |
| Impression A4 | Présent | Test réel imprimante et rendu PDF sur appareil |
| Partage direct du PDF de facture | Ajouté : partage Android via FileProvider et Intent ACTION_SEND | Comparer le rendu au document web (coordonnées, pied de page, paramètres de marque, pagination longue) et tester Gmail/WhatsApp/autres applications |
| Clients, fournisseurs, historique client, soldes et règlements | Présent | Vérifier actions disponibles et permissions |
| Achats, détails et livraisons | Présent | Vérifier l'intégralité des détails et historiques |
| Dépenses | Présent en lecture/création | Comparer toutes les actions de ligne du site |
| Caisse : ouverture, mouvements, clôture, historique | Présent | Tester clôture et calculs avec jeu de test |
| Rapports jour/mois/année | Indicateurs principaux présents ; comparaison exhaustive des métriques web encore à faire | Comparer les 8 indicateurs du site (CA, nombre de ventes, encaissé, dépenses, achats, créances de période, créances globales, valeur du stock et marge brute) et les fuseaux horaires |
| Équipe et activation/suspension | Présent | Tester restrictions et erreurs |
| Permissions des rôles | Présent | Tester chaque permission avec plusieurs comptes |
| Paramètres entreprise | Présent | Tester chaque champ et vérifier la persistance côté site |
| Logo entreprise | Upload, compression, aperçu/retrait et insertion dans le PDF de facture ajoutés | Vérifier le chargement du logo sur tous les comptes et compléter les coordonnées, le pied de page et l'option de marque dans le document natif |
| Langue entreprise | Enregistrée | Les libellés natifs ne sont pas encore traduits dynamiquement |
| Notifications et préférences | Présent dans les paramètres entreprise | Tester génération, lecture, destinataires et rafraîchissement |
| Établissements | Présent | Tester activation/désactivation et limites du backend |
| Profil personnel | Lecture/modification, photo avec compression/aperçu/retrait et suppression du compte personnel présentes | Tester avec un compte employé ; restrictions propriétaire/dernier administrateur appliquées par le serveur |
| Sessions et changement de mot de passe | Présent | Tester révocation, expiration et changement de mot de passe |
| Apparence | Améliorée | Les polices Arial/Verdana utilisent le sans-serif Android ; Georgia utilise le serif Android, pas les fichiers de polices exacts du navigateur |
| Abonnement : formule, échéance, historique | Présent | Vérifier tarifs et états avec les données renvoyées par le serveur |
| Demande Orange Money avec justificatif image/PDF | Présent | Tester les deux types de fichiers, limites et demandes déjà en attente |
| Code d'activation | Présent | Tester code expiré, utilisé, invalide et appartenant à une autre entreprise |
| Administration centrale : synthèse, entreprises, statuts, abonnements, paiements | Présent | Tests avec compte plateforme de test |
| Création d'entreprise par l'administration centrale | Ajoutée dans cette révision | Vérifier e-mail déjà utilisé et création atomique |
| Gestion des administrateurs plateforme | Présent | Tester propriétaire principal et administrateur secondaire |
| Justificatif image de paiement | Aperçu présent | Tester images lourdes et formats invalides |
| Justificatif PDF de paiement | Aperçu natif de la première page ajouté (limite de 12 Mo) | Tester les PDF réels, corrompus, volumineux et les justificatifs multi-pages ; prévoir une ouverture complète si nécessaire |
| Corbeille et restauration | Présent | Tester types d'objets, dépendances et suppression définitive |
| Export/restauration JSON et historique de sauvegarde | Présent | Tester archive invalide, grande archive et restauration non destructive |
| Journal d'audit | Lecture présente | Vérifier filtres, pagination et exhaustivité |
| Suppression définitive de l'entreprise | Ajoutée dans cette révision, propriétaire uniquement, avec export confirmé, nom exact, mot de passe et confirmation supplémentaire | Tester avec entreprise de test uniquement |
| Recherche par rubrique du site | Recherche ajoutée automatiquement dans les pages web ; Android ne présente pas encore de champ de recherche équivalent dans chaque module | Ajouter la recherche/filtre dans les listes natives, dont corbeille, clients, fournisseurs, achats, dépenses, ventes et factures |
| Restauration de la dernière page/position | Le site mémorise le dernier module et les positions de défilement ; Android revient au tableau de bord et ne restaure pas ces positions | Mémoriser/restaurer le dernier module et les états de défilement de façon isolée par entreprise/utilisateur |

## Écarts techniques à traiter

1. **Pagination et plafonds serveur :** l'inspection de `server.js` confirme notamment : factures 100, historique des ventes 200, ventes rapides 150, dépenses 500, audit 200, mouvements de stock 300, achats 300, paiements fournisseurs 300, historique de caisse 100, notifications 100, activité de sécurité 150, sauvegardes 100, paiements d'entreprise 50 et paiements centraux 200. Les produits et plusieurs répertoires ne présentent pas de limite explicite dans ces routes. Une interface native ne peut pas afficher les enregistrements qui ne sont jamais renvoyés. Ajouter une pagination serveur documentée et rétrocompatible sans plafonner le catalogue produits.
2. **Fuseaux horaires :** le rapport « aujourd'hui » du serveur utilise une frontière fondée sur `NOW()`. Harmoniser les périodes avec le fuseau configuré pour l'entreprise avant de certifier les chiffres.
3. **Erreurs et session :** uniformiser les réponses JSON/array, erreurs 401/402/403/409, reprise de session, annulation réseau et messages compréhensibles. Vérifier les actions répétées et les requêtes interrompues.
4. **Sécurité des pièces jointes :** tester tailles, MIME réel, contenu base64, PDF, images, mémoire et erreurs de lecture. Ne jamais accepter un succès visuel comme preuve de paiement.
5. **Logo et documents :** utiliser le logo entreprise et les paramètres de facturation dans les factures, exports et aperçus, comme le site.
6. **Langues :** les préférences de langue sont sauvegardées côté entreprise, mais la traduction native complète n'est pas encore équivalente au mécanisme web.
7. **Suppression de compte/d'entreprise :** reproduire les confirmations et contrôles du serveur. Ne jamais exposer ces actions sans avertissement clair ni exiger une suppression depuis un écran général.

## Vérifications de livraison obligatoires
- Compilation propre de la dernière révision (pas seulement d'un commit antérieur).
- Inspection de l'APK : applicationId, versionCode/versionName, signature stable, ABI, taille et permissions.
- Tests automatisés des fonctions critiques et tests d'interface lorsque l'environnement le permet.
- Tests sur un compte d'entreprise de test et un compte administrateur plateforme de test, jamais en modifiant les données réelles du propriétaire.
- Installation/mise à jour sur Samsung A16 physique : ouverture, connexion, menu défilant, paramètres, thème, couleurs, abonnement, pièces jointes, impression, rotation, reprise après fermeture et faible connexion.
- Contrôle multi-entreprises : aucune fuite de données ni action hors périmètre.
- Ne livrer une APK que lorsque les écarts bloquants sont clos ; distinguer explicitement ce qui a été compilé, testé en émulateur et testé sur appareil réel.

## Hors périmètre à ne pas inventer
Le backend actuel ne fournit pas un vrai mode hors ligne ni une gestion de stock par établissement entièrement cloisonnée. L'application doit rester cohérente avec le site et ne pas créer de données locales concurrentes.


## Revue complémentaire du 20 décembre 2026 — état après les derniers commits

### Éléments nouvellement ajoutés
- Partage direct des factures PDF depuis le détail de facture, avec URI de partage protégée par Android FileProvider.
- Aperçu natif de la première page des justificatifs PDF dans l'administration centrale ; taille de fichier décodée plafonnée à 12 Mo pour éviter une consommation mémoire excessive.
- Chargement du logo entreprise dans l'écran Factures et insertion dans les documents PDF natifs (impression et partage).
- Le texte d'aide de l'administration centrale a été corrigé.
- Dernière compilation GitHub Actions réussie : run 104, commit `55e88bec5b69c5cb3bd28e51c16072dbc3299aca`. APK debug généré, taille 16 955 374 octets. Cela confirme la compilation, pas la validation fonctionnelle sur appareil.

### Écarts Android confirmés à traiter
1. **Recherche dans les modules :** le site ajoute un champ de recherche à chaque rubrique et filtre les lignes/cartes affichées. L'application native ne dispose pas encore de mécanisme de recherche équivalent dans les écrans de listes. La corbeille native n'a pas non plus les filtres texte et type du site.
2. **Reprise de navigation :** le site mémorise le dernier module ouvert et les positions de défilement par entreprise/utilisateur. Android ne restaure pas encore cet état après relancement.
3. **Langues :** Android enregistre le choix fr/en/es/pt/ar, mais les écrans restent majoritairement écrits en français ; il n'y a pas de dictionnaire natif complet, ni gestion RTL arabe. Le sélecteur ne doit pas être présenté comme une traduction achevée.
4. **Guide :** le guide Android actuel est un bref résumé de deux paragraphes, tandis que le guide web comporte des instructions plus détaillées. Reprendre les rubriques, procédures et avertissements du guide web.
5. **PDF de facture :** partage et logo sont ajoutés, mais le générateur natif reste plus sommaire que le document web. Il faut vérifier et reproduire le nom légal, coordonnées, devise, pied de page, option d'affichage de la marque ISMAGLOBAL, remises et rendu multi-pages ; le rendu ne doit pas couper ni superposer les totaux.
6. **Rapports :** les sept cartes natives reprennent les principaux indicateurs, mais il reste à comparer chaque formule et chaque période au site. La frontière de la journée doit utiliser le fuseau de l'entreprise ; la cohérence des chiffres doit être prouvée avec un jeu de données de test.
7. **Listes et volumes :** les API serveur ont des limites fixes (factures 100, ventes 200, ventes rapides 150, dépenses 500, audit 200, mouvements 300, achats 300, paiements fournisseurs 300, caisse 100, notifications 100, activité sécurité 150, sauvegardes 100, paiements entreprise 50, paiements plateforme 200). Pas de pagination serveur complète identifiée. Les produits ne doivent pas recevoir de limite artificielle.
8. **Tests de parcours et robustesse :** pas encore de preuve de tests exhaustifs sur les rôles, les permissions, les erreurs réseau, les doubles soumissions, les reprises de session, les fichiers réels et les opérations destructives.
9. **Samsung A16 :** aucun test physique complet n'a été réalisé. Les comportements d'installation, reprise après fermeture, clavier, mémoire, partage et impression restent à vérifier sur l'appareil réel.

### Ce qui n'est pas à présenter comme un manque propre à Android
- La lecture par caméra des codes-barres n'est pas un parcours web repéré : le site permet surtout de saisir/conserver le champ code-barres. Le scan caméra est une amélioration éventuelle, pas une fonction web à parité.
- Le mode hors ligne et le stock indépendant par établissement ne sont pas fournis par le backend actuel ; ne pas les simuler localement.


## Revue de traitement — 20 décembre 2026 (branche Android uniquement)

### Corrections réalisées dans le code natif
- Corbeille : ajout d'une recherche sur libellé, type, date, auteur et identifiant, d'un filtre dynamique par type et d'un compteur de résultats. Les actions de restauration et de suppression protégée par mot de passe sont conservées.
- Recherche native ajoutée dans les historiques de ventes, factures, répertoires clients/fournisseurs, achats et dépenses. Ces recherches filtrent localement les enregistrements déjà reçus ; elles ne lèvent pas les plafonds des API serveur.
- Guide natif remplacé par un guide structuré : configuration de l'entreprise, produits, équipe, stocks, inventaire, ventes, factures, clients, fournisseurs, achats, dépenses, caisse, rapports, sécurité et sauvegardes. Guide de l'administration centrale enrichi avec les contrôles de paiement.
- Dernier module visité mémorisé localement par adresse e-mail et entreprise, puis restauré à la reconnexion/session suivante, sous réserve des contrôles de rôle. Les positions de défilement ne sont pas encore restaurées.
- Aucune donnée métier n'est mise en cache pour simuler un mode hors ligne.

### Écarts toujours ouverts
1. Recherche/filtres : compléter les rubriques natives restantes et vérifier les filtres avancés du site ; la recherche locale ne remplace pas la pagination serveur.
2. Navigation : enregistrer/restaurer les positions de défilement pour chaque écran.
3. Langues : traductions natives complètes fr/en/es/pt/ar et RTL arabe toujours absentes.
4. Pagination : plafonds des routes serveur à supprimer ou rendre paginables de manière rétrocompatible, sans plafond artificiel sur les produits.
5. Rapports : comparer toutes les formules et aligner les bornes de période sur le fuseau de l'entreprise.
6. PDF : compléter la parité visuelle et fonctionnelle (coordonnées, paramètres de marque, devise, remise, pied de page et multipage).
7. Tests : parcours automatisés, comptes de test multi-rôles, réseau instable, double soumission, pièces jointes, impression et installation réelle Samsung A16.
8. Le dernier code modifié doit passer une compilation CI avant de considérer ces corrections comme validées.
