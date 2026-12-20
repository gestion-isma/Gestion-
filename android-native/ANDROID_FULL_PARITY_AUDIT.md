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
| Partage direct du PDF de facture | Manquant | Ajouter partage Android sécurisé |
| Clients, fournisseurs, historique client, soldes et règlements | Présent | Vérifier actions disponibles et permissions |
| Achats, détails et livraisons | Présent | Vérifier l'intégralité des détails et historiques |
| Dépenses | Présent en lecture/création | Comparer toutes les actions de ligne du site |
| Caisse : ouverture, mouvements, clôture, historique | Présent | Tester clôture et calculs avec jeu de test |
| Rapports jour/mois/année | Indicateurs principaux présents ; comparaison exhaustive des métriques web encore à faire | Comparer les 7 indicateurs du site (CA, nombre de ventes, encaissé, dépenses, achats, créances, valeur du stock, marge brute) et fuseaux horaires |
| Équipe et activation/suspension | Présent | Tester restrictions et erreurs |
| Permissions des rôles | Présent | Tester chaque permission avec plusieurs comptes |
| Paramètres entreprise | Présent | Tester chaque champ et vérifier la persistance côté site |
| Logo entreprise | Upload, compression, aperçu et retrait ajoutés | Propager le logo dans les en-têtes et les documents natifs comme sur le site |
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
| Justificatif PDF de paiement | Pas de visualisation native réelle | Ajouter ouverture/aperçu PDF |
| Corbeille et restauration | Présent | Tester types d'objets, dépendances et suppression définitive |
| Export/restauration JSON et historique de sauvegarde | Présent | Tester archive invalide, grande archive et restauration non destructive |
| Journal d'audit | Lecture présente | Vérifier filtres, pagination et exhaustivité |
| Suppression définitive de l'entreprise | Ajoutée dans cette révision, propriétaire uniquement, avec export confirmé, nom exact, mot de passe et confirmation supplémentaire | Tester avec entreprise de test uniquement |
| Recherche universelle du site | Pas de recherche globale native équivalente identifiée | Ajouter une recherche globale multi-modules si elle fait partie du parcours attendu |
| Restauration de la dernière page/position | Pas de parité complète identifiée | Décider et reproduire la restauration de navigation mobile |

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
