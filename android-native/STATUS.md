# ISMAGLOBAL Android — état d'avancement et audit

## Architecture actuelle

- Application Android native Kotlin + Jetpack Compose (pas de WebView).
- API partagée avec le site : `https://gestion-p5z4.onrender.com`.
- Authentification par session serveur et cookies OkHttp.
- Cookies de session persistés chiffrés avec AES-GCM et une clé Android Keystore.
- Code isolé sur la branche `android-native-foundation`. La branche `main` et le service Render de production ne sont pas modifiés par ce travail.
- La CI produit actuellement un APK **debug** ; ce n'est pas encore une version signée de distribution.

## Modules Android présents

- Connexion et déconnexion avec les identifiants du site.
- Tableau de bord.
- Produits : consultation, création/modification/suppression et ajustement de stock.
- Vente rapide avec contrôle des quantités et clé d'idempotence réutilisée après un échec réseau tant que l'écran reste ouvert.
- Caisse : ouverture, mouvements, clôture, résumé et historique.
- Historique des ventes.
- Factures : liste, détail et règlements partiels.
- Répertoire clients et fournisseurs ; historique client, soldes et règlements fournisseurs.
- Dépenses.
- Achats : plusieurs lignes d'articles, fournisseur facultatif selon le paramétrage, montant payé, mise à jour du stock et historique détaillé.
- Rapports : jour, mois, année, ventes, encaissements, dépenses, achats, marge brute estimée, valeur du stock et créances.
- Équipe : liste, création de comptes employés et suspension/réactivation selon le rôle et les protections du serveur.
- Profil : modification du nom et du téléphone, changement de mot de passe, consultation et révocation des autres sessions.

## Modules du site encore à porter

- Inscription, vérification de compte et récupération/réinitialisation du mot de passe.
- Gestion détaillée des permissions par rôle.
- Établissements / boutiques / entrepôts.
- Paramètres de l'entreprise, de facturation et de devise.
- Moyens de paiement configurables.
- Notifications et préférences.
- Apparence et préférences utilisateur.
- Journal d'audit et activité de sécurité.
- Export, sauvegardes et restauration des données.
- Corbeille, archivage et restauration.
- Abonnement : formule, paiement manuel, preuves, demandes et codes d'activation.
- Administration centrale de la plateforme.
- Fonctions documentaires à valider : impression A4, partage de facture, export et éventuel scan de codes-barres.

## Points de vigilance relevés

1. **Environnement de test :** l'application utilise actuellement l'API du site en production. Toute création faite avec un compte réel écrit donc dans les données réelles de cette entreprise. Les essais doivent utiliser une entreprise de test dédiée ; aucune donnée de démonstration ne doit être injectée dans les comptes clients.
2. **Limites de listes côté serveur :** plusieurs routes renvoient un nombre fixe d'éléments (par exemple achats et règlements fournisseurs : 300 ; dépenses : 500 ; notifications : 100 ; audit : 150). Une pagination serveur est nécessaire pour garantir l'accès à tout l'historique.
3. **Historique client :** la route serveur actuelle relie les factures au client par son nom. Des clients homonymes peuvent donc rendre l'historique ambigu. Il faut basculer sur une relation par identifiant client.
4. **Rapports :** la période « aujourd'hui » du rapport utilise le fuseau horaire du serveur, alors que le tableau de bord applique explicitement Africa/Conakry. Ces deux calculs doivent être harmonisés.
5. **Vente et réseau :** la clé d'idempotence évite une double vente lors d'une nouvelle tentative dans le même écran ; sa conservation après fermeture forcée de l'application reste à renforcer.
6. **Essais réels :** une compilation CI ne prouve pas le fonctionnement sur le Samsung A16. Les parcours, autorisations, erreurs réseau, impression et comportement après redémarrage doivent encore être testés sur appareil.

## Critères avant diffusion

- Compilation propre de la dernière révision.
- Tests sur appareil Android réel, notamment connexion, reprise de session, vente, caisse, achats, facture et permissions.
- Vérification des rôles et de l'isolation multi-entreprises.
- Pagination des historiques et correction des points serveur signalés.
- Finalisation des modules restants.
- Signature release, versionnement, sauvegarde et procédure de mise à jour.
