# Audit produit et technique ISMAGLOBAL

**Date de l'audit : 19 décembre 2026**  
**Dépôt contrôlé :** gestion-isma/Gestion- — branche main  
**Service :** Render, service web ISMAGLOBAL  
**Base examinée :** gestora-db / PostgreSQL 18

## 1. Portée et niveau de confiance

Cet audit combine l'inspection du code serveur et navigateur, des migrations SQL, du workflow de validation et une lecture en temps réel du schéma et de quelques agrégats de la base Render.

Il ne constitue pas un audit de sécurité indépendant, un test d'intrusion, une certification comptable, ni une recette manuelle exhaustive sur tous les téléphones. Les parcours nécessitant des transactions réelles Orange Money, un test de restauration complet ou des utilisateurs de test supplémentaires ne sont pas considérés comme validés simplement parce que le code existe.

## 2. Diagnostic exécutif

ISMAGLOBAL dispose déjà d'un socle réel : application multi-entreprises, authentification, administration centrale, rôles, produits, ventes rapides, factures, achats, fournisseurs, dépenses, caisse, inventaire, rapports, paramètres, abonnements et migrations PostgreSQL.

Le principal risque n'est pas l'absence d'écrans supplémentaires. C'est la cohérence de bout en bout des données financières, l'identité et les permissions, la résilience de la base, la vérification des flux métiers et la couverture de tests.

**État recommandé : bêta contrôlée.** Ne pas présenter aujourd'hui la plateforme comme un ERP complet, un logiciel comptable certifié ou un point de vente utilisable hors connexion. Les bases sont bonnes, mais les chantiers critiques ci-dessous doivent être terminés avant une commercialisation à grande échelle.

## 3. Ce qui existe déjà

### 3.1 Périmètre fonctionnel constaté
- Site public, inscription et connexion.
- Espace entreprise et tableau de bord.
- Catalogue produits et stocks.
- Ventes rapides, facturation, paiements partiels et historique commun.
- Clients, fournisseurs, achats, livraisons, dépenses et caisse.
- Ajustements d'inventaire avec motif et journal des mouvements.
- Comptes d'équipe, rôles et permissions personnalisables.
- Établissements, paramètres, notifications, sécurité et corbeille.
- Rapports de gestion.
- Abonnements et demandes de paiement avec validation manuelle dans l'administration centrale.
- Portail central distinct à /admin.
- Application web responsive et coque PWA avec cache des ressources statiques.

### 3.2 Architecture constatée
- Node.js 22, Express et PostgreSQL 18.
- Sessions persistantes dans PostgreSQL.
- Mots de passe traités avec bcrypt.
- Migrations transactionnelles et versionnées, avec empreinte SHA-256 et verrou consultatif.
- Cloisonnement principal par company_id et contrôles de permissions côté serveur.
- Une table d'apparence séparée par utilisateur.
- Une seule formule d'abonnement commerciale Pro : 50 000 GNF / 1 mois, 280 000 GNF / 6 mois et 500 000 GNF / 12 mois. Essai initial de 21 jours.

## 4. Corrections déjà réalisées pendant l'audit

Les modifications ci-dessous ont été enregistrées sur main. Leur présence dans Git ne signifie pas à elle seule que chaque scénario a passé un test fonctionnel réel.

### 4.1 Contrôle d'accès centralisé
- Les API métier repassent par une vérification centrale du compte, de l'entreprise et de l'abonnement.
- Le serveur revalide l'utilisateur actif et rafraîchit son rôle pour éviter qu'une session ancienne conserve des droits retirés.
- Les routes de connexion, déconnexion, inscription, vérification de session, réinitialisation de mot de passe et renouvellement restent accessibles selon leur rôle.
- Les routes centrales conservent leur propre vérification d'administrateur central.

### 4.2 Propriété de l'entreprise et équipe
- Migration 016 : ajout de owner_user_id et identification du premier administrateur actif existant pour chacun des espaces existants.
- Les nouvelles entreprises auto-inscrites et celles créées par l'administration centrale enregistrent leur propriétaire.
- La création d'un autre Administrateur ou Gérant est réservée au propriétaire principal.
- Un responsable ne peut pas suspendre son propre compte depuis l'API d'équipe.
- Le compte propriétaire est protégé contre la suspension ou la suppression personnelle sans transfert préalable.
- La suppression définitive de l'entreprise est vérifiée contre le propriétaire réel, pas seulement contre un rôle Administrateur.

### 4.3 Protection de l'authentification
- Migration 016 : table distribuée de limitation d'authentification.
- Limites ajoutées aux tentatives d'inscription et de connexion, par IP et par adresse e-mail normalisée.
- Réponse générique pour les identifiants invalides et vérification bcrypt d'une empreinte factice pour les adresses inconnues.
- La conservation et le nettoyage périodique des clés de limitation restent à industrialiser.

### 4.4 Traçabilité et cohérence du stock
- Le stock initial d'un nouveau produit génère désormais un mouvement d'ouverture dans la même transaction.
- La migration 016 a consigné un point d'ouverture pour les stocks non nuls déjà présents.
- La modification d'une fiche produit ne peut plus remplacer silencieusement la quantité en stock.
- L'écran d'édition indique que le stock doit être corrigé via l'Inventaire.

### 4.5 Ventes rapides et concurrence réseau
- Migration 016 : clé d'idempotence par entreprise sur les ventes rapides.
- Migration 017 : empreinte du contenu associé à la clé.
- Le serveur agrège les quantités répétées d'un même produit avant de vérifier le stock, évitant qu'une vente contienne plusieurs lignes qui dépassent ensemble la disponibilité.
- Le client conserve la même clé lors d'une nouvelle tentative après une erreur réseau et désactive le bouton pendant l'enregistrement.
- La même clé ne peut pas valider un contenu différent.

### 4.6 Caisse rattachée à une session
- Migration 018 : lien explicite entre les encaissements espèces, les ventes rapides et leur session de caisse.
- Les nouveaux encaissements espèces de factures et ventes rapides exigent une caisse ouverte.
- Les mouvements manuels et la clôture verrouillent la session, afin de sérialiser les écritures concurrentes.
- Le solde théorique et la clôture utilisent désormais les identifiants de session plutôt qu'une simple fenêtre temporelle.
- Les anciennes opérations pour lesquelles aucune session historique ne peut être identifiée restent non rattachées ; elles ne sont pas attribuées artificiellement.

### 4.7 Sauvegarde opérationnelle
- Les exports et restaurations d'entreprise incluent désormais les ventes rapides et leurs lignes, auparavant omises.
- L'ordre de restauration respecte les dépendances entre sessions de caisse, ventes et lignes associées.
- Le récapitulatif des données exportables compte les lignes de ventes rapides.
- Migration 019 : index unique partiel pour empêcher deux demandes d'abonnement en attente simultanées pour la même entreprise.

### 4.8 Interface et livraison
- La personnalisation d'apparence est située dans l'espace Paramètres et sauvegardée par utilisateur.
- Les employés disposent d'un accès à leurs préférences personnelles sans obtenir les réglages administratifs de l'entreprise.
- Le cache PWA a été versionné pour renouveler les ressources statiques.
- Le workflow GitHub de syntaxe a été activé sur main et les pull requests.
- Une vérification syntaxique est exécutée avant le démarrage du serveur.

## 5. Constat de la base de données au moment de l'audit

Les requêtes effectuées étaient en lecture seule et ne contenaient pas de données personnelles nominatives.

- 4 espaces entreprise non centraux et 5 comptes utilisateur observés au moment de la lecture.
- 4 entreprises sur 4 avaient un propriétaire principal renseigné après la migration 016.
- 2 ventes rapides historiques étaient présentes avant l'ajout des clés d'idempotence ; elles gardent leur historique et leur clé reste nulle. Les nouvelles ventes exigent une clé.
- 1 ancien encaissement de facture et 1 ancienne vente rapide en espèces n'avaient pas de session de caisse identifiable lors de la migration 018. Ils restent conservés mais non rattachés.
- Aucune entreprise n'avait plusieurs demandes d'abonnement en attente lors de la vérification préalable à l'index unique 019.
- La base était disponible au moment de la vérification.

## 6. Risques et manques prioritaires

### P0 — à traiter avant l'ouverture commerciale à grande échelle

#### A. Durabilité de PostgreSQL — critique et datée
La base Render gestora-db est sur le plan Free et l'API Render affiche une expiration au **16 janvier 2027 à 02 h 43 UTC**. Cette échéance doit être traitée immédiatement.

Décision à prendre :
1. passer la base sur un plan payant adapté et vérifier ses sauvegardes/PITR ; ou
2. migrer vers une autre base durable, en prévoyant une fenêtre de bascule, un dump vérifié, un test de restauration et un contrôle des écritures récentes.

Ne pas supprimer, recréer ou migrer la base sans sauvegarde testée. Le retour arrière doit être planifié avant la bascule.

#### B. Vérification de l'adresse e-mail à l'inscription
Le parcours de vérification est désormais implémenté et la route publique ne crée plus de compte avant la preuve de possession de la boîte e-mail. Le code OTP à six chiffres est haché, expire après 10 minutes, comporte une limite d'essais et le payload contenant le hash du mot de passe est effacé après consommation.

**Reste bloquant pour l'ouverture publique :** l'inventaire des variables directement déclarées sur Render montre OTP_PEPPER, mais pas BREVO_API_KEY ni EMAIL_FROM. Les variables éventuellement héritées d'un groupe lié ne sont pas visibles dans cet inventaire. Tant que le fournisseur transactionnel n'est pas configuré, l'inscription répond volontairement avec une erreur 503. Il faut vérifier les groupes Render, configurer les variables manquantes sans exposer les secrets, puis tester la réception réelle d'un code.

#### C. Tests fonctionnels et d'isolation multi-entreprises
La validation actuelle vérifie la syntaxe, pas les règles métier. Il manque une suite automatisée qui crée au moins deux entreprises et teste :
- impossibilité de lire, modifier, supprimer ou exporter les données de l'autre entreprise ;
- isolation des fichiers de preuve de paiement ;
- refus d'accès d'un employé suspendu ;
- refus des modules métier après expiration ou suspension d'abonnement ;
- accès maintenu à la page de renouvellement ;
- limites propres à chaque rôle et absence d'élévation de privilèges ;
- stock jamais négatif même sous requêtes concurrentes ;
- clé idempotente et double clic sur une vente ;
- clôture de caisse pendant une tentative d'encaissement ;
- validation de paiement en double ;
- export et restauration avec toutes les familles de lignes.

#### D. Sauvegarde et restauration vérifiées
L'export JSON par entreprise n'est pas un dump de la base : il ne remplace ni les sauvegardes gérées par Render, ni une sauvegarde complète hors site.

À mettre en place :
- sauvegardes automatiques selon le plan retenu ;
- copie indépendante, chiffrée et hors du service de production ;
- politique de rétention explicite ;
- test de restauration périodique dans une base isolée ;
- procédure documentée de reprise après incident ;
- vérification que les preuves de paiement et autres pièces jointes sont couvertes par une sauvegarde complète.

#### E. Durcissement réseau et HTTP
La liste d'accès réseau de PostgreSQL était réglée sur 0.0.0.0/0 lors de l'audit. C'est une exposition réseau large, même si l'authentification et TLS restent nécessaires. Identifier les flux Render réels et réduire cette liste sans casser le service.

La politique Content Security Policy est désactivée dans Helmet. Il faut inventorier les scripts/CDN utilisés, mettre en place une CSP testée et supprimer progressivement les exceptions. Vérifier aussi HSTS, cookies secure/httpOnly/sameSite, durée de session, rotation et révocation.

### P1 — cœur de gestion professionnelle

#### A. Caisse, achats et dépenses
La caisse suit les encaissements espèces de factures et de ventes rapides ainsi que les mouvements manuels. Les paiements de fournisseurs et dépenses ne sont pas encore reliés à un mode de règlement et à une session de caisse.

À construire :
- mode de paiement pour chaque dépense et règlement fournisseur ;
- association au compte/caisse/session correspondant ;
- interdiction ou traitement contrôlé d'une sortie sans session ouverte ;
- rapprochement espèces, banque, Orange Money, MTN et carte ;
- clôture avec solde attendu, solde compté, écart, motif et validation ;
- séparation des fonds d'ouverture, recettes, dépenses et retraits ;
- journaux non modifiables après clôture, avec correction par contre-écriture.

#### B. Fiscalité et facturation
Des champs de configuration de taxe existent, mais le calcul fiscal n'est pas encore intégré à toute la chaîne de facturation et de reporting.

À définir avant développement :
- pays et régime fiscal de l'entreprise ;
- taxe incluse ou ajoutée au prix ;
- taux, exonérations et arrondis ;
- facture conforme au cadre légal applicable ;
- numérotation sans collision ;
- avoir et remboursement ;
- export pour l'expert-comptable.

Aucun taux fiscal ne doit être imposé sans décision métier et validation locale.

#### C. Gestion multi-établissements et stocks
Les établissements peuvent être créés, mais la quantité produit reste commune à l'entreprise.

À développer :
- stock par dépôt/boutique ;
- transfert inter-sites ;
- réception et expédition ;
- inventaire par site ;
- coût et valorisation par site ;
- droit d'accès limité à certains établissements ;
- journal des mouvements inter-sites.

#### D. Cycle commercial complet
Ajouter les documents et états manquants :
- devis avec validité et conversion en facture ;
- commandes clients et réservations ;
- bons de préparation et de livraison ;
- retours partiels et complets ;
- avoirs, remboursements et annulations contrôlées ;
- commandes fournisseurs, réception partielle et retour fournisseur ;
- historique des prix et remises autorisées.

#### E. Créances, dettes et trésorerie
Les soldes de factures existent, mais il faut développer :
- échéances et conditions de paiement ;
- balance âgée clients/fournisseurs ;
- relevé de compte client et fournisseur ;
- relances et promesses de paiement ;
- prévision de trésorerie ;
- rapprochement bancaire ;
- suivi des impayés et des paiements partiels dans le temps.

#### F. Modèle d'identité multi-entreprises
Le modèle actuel associe un compte utilisateur à un seul company_id et l'adresse e-mail est globalement unique. Une personne qui dirige plusieurs entreprises doit donc aujourd'hui jongler avec des comptes séparés.

À terme, introduire une identité utilisateur commune, une table d'appartenance entreprise/utilisateur, un sélecteur d'espace et un rôle par entreprise. Cela demande une migration soignée et des tests d'isolation complets.

#### G. Produits et coûts
Compléter le catalogue avec unités de mesure, conversion d'unités, variantes, images, lots, numéros de série, dates d'expiration, seuils par site et politique de coût de stock explicitement choisie (coût moyen pondéré ou FIFO, selon le besoin). La marge actuelle est une estimation à partir des coûts enregistrés sur les lignes.

### P2 — qualité, croissance et différenciation

- Icônes PWA et écrans d'installation complets.
- Accessibilité : navigation clavier, libellés, contraste, tailles et lecteur d'écran.
- Pagination serveur, filtres robustes et recherche sur grands volumes.
- Exports CSV/Excel/PDF professionnels et états personnalisables.
- Import CSV avec prévisualisation, validation, erreurs ligne par ligne et annulation.
- Notifications réellement distribuées par e-mail/SMS/push avec préférences et journal d'envoi.
- API partenaire, webhooks et intégrations comptables/e-commerce.
- Multi-devises, taux de change historisés et conversion des rapports.
- Tableau de bord personnalisable et rapports programmés.
- Fonctionnement hors ligne encadré pour un point de vente, avec file locale, synchronisation, idempotence et résolution des conflits. Le cache PWA actuel ne rend pas les ventes hors ligne disponibles.
- Documentation utilisateur, tutoriels, politique de confidentialité, conditions générales, support et SLA.

## 7. Plan d'exécution recommandé

### Phase 0 — continuité et protection
1. Résoudre l'échéance de la base Free avant le 16 janvier 2027.
2. Configurer et tester une sauvegarde hors site.
3. Fermer proprement le risque de réseau PostgreSQL trop ouvert.
4. Configurer le fournisseur transactionnel et valider la réception réelle des OTP d'inscription.
5. Mettre en place les tests multi-entreprises, permissions, abonnements, stock, caisse et restauration.
6. Créer une base de préproduction isolée.

### Phase 1 — fiabilité métier
1. Finaliser la caisse et les liens des dépenses/achats.
2. Finaliser les taxes et factures selon les règles validées.
3. Ajouter les devis, commandes, livraisons, retours et avoirs.
4. Ajouter les créances, dettes, échéanciers et rapprochements.
5. Définir la méthode de coût de stock et la marge.

### Phase 2 — déploiement multi-sites
1. Stocks par établissement et transferts.
2. Identité commune avec plusieurs espaces d'entreprise.
3. Permissions par site et journal détaillé.
4. Import/export volumineux et pagination.

### Phase 3 — industrialisation et extension
1. Optimiser PostgreSQL, index, rétention et observabilité.
2. Vérifier les performances et la charge.
3. Terminer l'accessibilité, le multilingue et la PWA.
4. Intégrer des partenaires et moyens de paiement après validation contractuelle/technique.
5. Étendre pays par pays après adaptation fiscale, linguistique et monétaire.

## 8. Critères minimums avant le lancement public

Le lancement public ne devrait être autorisé que lorsque :
- la base est sur une offre durable et son expiration est maîtrisée ;
- une restauration complète est démontrée ;
- le fournisseur e-mail transactionnel est configuré et un OTP d'inscription est reçu puis validé de bout en bout ;
- des tests prouvent l'isolation de deux entreprises ;
- les essais expirés et abonnements suspendus sont testés ;
- les ventes, factures, achats, stock et caisse sont rapprochés par des scénarios automatisés ;
- la vérification manuelle des paiements et la séparation des accès centraux sont testées ;
- les documents et calculs fiscaux sont validés pour le pays de lancement ;
- les sauvegardes, alertes et procédures de reprise sont documentées.

## 9. Conclusion

La priorité n'est pas d'ajouter immédiatement vingt modules. Il faut d'abord garantir qu'une vente ne soit jamais enregistrée deux fois, qu'un stock ne change jamais sans trace, qu'une entreprise ne puisse jamais voir les données d'une autre, qu'un encaissement soit rattaché à la bonne caisse et que les données puissent être restaurées.

Les fondations commencent à être renforcées dans ce sens. La suite doit suivre l'ordre des phases ci-dessus, avec tests et validation après chaque bloc.


### 4.9 Protection contre les requêtes intersites
- Les mutations API vérifient désormais l'origine HTTP lorsqu'un navigateur fournit Origin ou Referer ; une origine différente de l'hôte courant est refusée.
- La génération des alertes de stock a été sortie de la route GET de lecture vers une route POST explicite.
- L'export opérationnel qui enregistre une entrée d'historique est lui aussi passé de GET à POST.
- Le cookie de session conserve HttpOnly, Secure en production et SameSite=Lax. Le contrôle Origin/Referer ajoute une défense supplémentaire contre les requêtes intersites.
- Les clients non-navigateurs qui ne fournissent ni Origin ni Referer restent compatibles ; les intégrations externes devront être authentifiées et documentées séparément.


### 4.10 Transfert de propriété et gestion des limites
- L'identité du propriétaire principal est désormais enregistrée et protégée.
- Il reste à construire un parcours sécurisé de transfert de propriété : authentification renforcée du propriétaire actuel, confirmation du nouvel utilisateur, journal d'audit, refus des transferts vers un compte suspendu et procédure de récupération en cas de perte d'accès.
- La suppression du compte propriétaire est volontairement bloquée tant qu'un transfert n'a pas eu lieu. Sans écran de transfert, cette suppression ne peut pas être finalisée depuis l'interface.
- La table auth_rate_limits doit faire l'objet d'une purge périodique de ses anciennes clés afin d'éviter une croissance indéfinie.


### 4.11 Cohérence des informations commerciales publiques
- La page d'accueil affichait encore les anciennes offres Starter/Pro et les anciens montants, alors que l'API et l'espace abonnement utilisaient déjà une formule Pro unique.
- La page publique affiche maintenant uniquement les tarifs validés : 50 000 GNF / 1 mois, 280 000 GNF / 6 mois et 500 000 GNF / 12 mois.
- La durée d'essai affichée sur la page d'accueil est alignée sur les 21 jours réellement configurés.
- Un contrôle automatique de cohérence du contenu commercial est ajouté à la commande `npm run check` et au workflow GitHub Actions pour empêcher le retour des anciens tarifs sur la page publique.

### 4.12 Protection de l'adresse e-mail du profil
- Le profil ne permet plus de remplacer l'adresse e-mail de connexion par une adresse non vérifiée.
- Cette modification est refusée côté serveur tant qu'un parcours de vérification dédié n'est pas disponible. Le contrôle ne repose pas uniquement sur l'interface.
- **État historique :** ce défaut a été corrigé dans le chantier 4.16 ci-dessous. Le parcours OTP d'inscription est raccordé ; seule la configuration du fournisseur transactionnel et la réception réelle restent à confirmer.

### 4.13 État des contrôles après les corrections
- Le dernier déploiement observé avant les corrections complémentaires était Live et les journaux montraient le démarrage du serveur sans nouvelle erreur d'initialisation PostgreSQL.
- Les 19 migrations versionnées sont présentes dans `schema_migrations`.
- Les dernières corrections (tarifs publics, garde-fou de changement d'e-mail et contrôle CI de cohérence) ont été poussées sur `main`. Leur mise en production doit être confirmée par le statut du dernier déploiement avant de les considérer comme actives.


### 4.14 Reproductibilité des dépendances
- Le dépôt ne contient actuellement aucun `package-lock.json`. Le workflow CI utilise donc `npm install` plutôt que `npm ci`, afin de ne pas échouer artificiellement.
- **Amélioration P1 :** générer et versionner un fichier de verrouillage validé, puis revenir à `npm ci` pour garantir des installations reproductibles en CI et en production.


#### Vérification de la configuration e-mail
- La liste des variables définies directement sur le service Render contient `OTP_PEPPER`, mais ne montre pas `BREVO_API_KEY` ni `EMAIL_FROM`.
- Cette lecture n'inclut pas les variables éventuellement héritées d'un groupe d'environnement Render. Il faut donc confirmer dans le Dashboard si ces deux clés sont fournies par un groupe lié avant de conclure que l'envoi est indisponible.


### 4.15 Sauvegarde PostgreSQL : vérification renforcée
- Le script `scripts/backup-db.sh` crée maintenant un dump PostgreSQL au format custom dans un fichier temporaire, vérifie qu'il est lisible avec `pg_restore --list`, puis le publie atomiquement dans le dossier `backups/`.
- Il génère une empreinte SHA-256 et applique des permissions locales restrictives (`umask 077`, fichiers en mode 0600).
- **Limite importante :** cette amélioration valide le fichier local, mais ne réalise pas son transfert hors site. Le dossier local d'un serveur Render n'est pas un stockage de sauvegarde durable. Une copie chiffrée indépendante et une restauration sur une base de test restent obligatoires avant de qualifier le plan de reprise comme opérationnel.
- Aucune restauration sur la base de production n'a été exécutée et aucune donnée de production n'a été modifiée par ce chantier.


### 4.16 Vérification réelle des adresses e-mail à l'inscription
- **Défaut critique corrigé :** auparavant, la route publique `/api/register` créait immédiatement l'entreprise et marquait l'adresse e-mail comme vérifiée sans preuve de possession de la boîte.
- Le parcours public est maintenant en deux étapes : demande d'inscription, envoi d'un OTP à six chiffres valable 10 minutes, puis création de l'entreprise et du propriétaire seulement après validation transactionnelle du code.
- Le mot de passe est haché avant d'être placé dans le payload temporaire du challenge OTP ; ce payload est effacé lorsque le code est consommé. Les codes restent limités en durée et en nombre d'essais.
- La route de vérification est explicitement autorisée avant authentification. Les comptes existants restent vérifiés ; les comptes créés par un administrateur autorisé sont explicitement marqués comme tels.
- La migration `020_require_verified_email.sql` retire la valeur par défaut de `email_verified_at`. Elle a été appliquée automatiquement avant le démarrage du serveur, grâce à l'exécution du migrateur au lancement.
- Contrôle PostgreSQL après migration : `email_verified_at` n'a plus de valeur par défaut ; les 5 comptes déjà présents restent vérifiés.
- Contrôles CI : le workflow GitHub Actions a validé la syntaxe serveur/navigateur et les contrôles statiques du parcours d'inscription.
- **Condition de mise en service :** la liste des variables directement déclarées sur Render contient `OTP_PEPPER`, mais pas `BREVO_API_KEY` ni `EMAIL_FROM`. Les variables éventuellement héritées d'un groupe Render ne sont pas visibles dans cette liste. Vérifier les groupes liés ; si elles sont absentes, les ajouter directement dans Render (sans communiquer les secrets dans le chat). Tant que le service e-mail n'est pas configuré, l'inscription publique répond volontairement avec une erreur 503 et ne crée aucun compte.
- Le déploiement du commit `2a86f05` est confirmé Live sur Render. Cela ne remplace pas un test réel de réception d'e-mail, qui reste bloqué par la configuration du fournisseur transactionnel.

### 4.17 Démarrage et migrations
- La commande de démarrage exécute désormais `npm run migrate` avant de lancer Express.
- Le migrateur utilise un verrou consultatif PostgreSQL, des transactions par migration et des empreintes SHA-256 ; il refuse de rejouer une migration dont le contenu aurait été modifié.
- La migration 020 a été observée dans les journaux Render puis vérifiée dans le schéma PostgreSQL.
- La commande `npm run check` vérifie aussi le parcours d'inscription et la syntaxe du script de sauvegarde.

### 4.18 Isolation multi-entreprises renforcée au niveau des relations PostgreSQL

- La route de restauration des archives valide maintenant les colonnes autorisées et vérifie l'appartenance à la même entreprise des factures, achats, ventes rapides, produits, fournisseurs et sessions de caisse référencés.
- Les anciennes sauvegardes qui ne contiennent pas encore le champ `company_id` dans les lignes de détail restent importables : l'entreprise est reprise du document parent après vérification.
- La migration `021_enforce_company_scoped_relations.sql` ajoute `company_id` aux lignes de détail des factures, achats et ventes rapides, puis installe des clés étrangères composites qui empêchent PostgreSQL d'associer un enfant à un parent ou produit d'une autre entreprise.
- Les paiements, mouvements de stock, mouvements de caisse, achats et ventes rapides disposent également de contraintes composites sur leurs relations sensibles.
- Avant migration, une vérification en lecture seule des 11 familles de relations existantes n'a révélé aucune incohérence inter-entreprises. Après migration, les 29 lignes de détail existantes ont conservé leur rattachement et aucune valeur `company_id` n'est manquante dans les tables contrôlées.
- Les 14 contraintes composites attendues et l'enregistrement de la migration 021 ont été vérifiés dans PostgreSQL. Le déploiement Render du commit `7a06e2d` est confirmé Live ; GitHub Actions a validé les contrôles du dépôt.
- **Vérification complémentaire :** une suite PostgreSQL d'intégration teste désormais les relations inter-entreprises, et une suite HTTP séparée couvre les sessions et autorisations applicatives. Les résultats de chaque exécution sont à consulter dans GitHub Actions ; la présence des scripts ne vaut pas, à elle seule, preuve de réussite.


## 4.19 — Tests HTTP des autorisations et sessions (19 décembre 2026)

Une suite d'intégration HTTP est ajoutée dans `scripts/test-http-access.js` et exécutée dans le pipeline CI après les migrations et les tests PostgreSQL d'isolation.

Elle démarre l'application Express sur un port local éphémère, crée des entreprises et des comptes temporaires dans la base CI, ouvre de vraies sessions via `POST /api/login`, puis vérifie :
- le refus d'accès d'un vendeur à la liste de l'équipe ;
- le refus d'accès d'un caissier aux paramètres réservés à la direction ;
- l'absence de lecture d'une facture appartenant à une autre entreprise ;
- l'accès autorisé du caissier à la caisse ;
- la prise en compte immédiate d'un changement de rôle sans reconnexion ;
- la révocation immédiate d'une session après désactivation du compte ;
- le refus d'une route réservée au propriétaire de la plateforme à un administrateur central secondaire.

Les données de test sont créées dans la base PostgreSQL éphémère de GitHub Actions et supprimées à la fin du test. Ces vérifications ne modifient pas la base de production. Le succès n'est établi qu'après exécution effective de l'étape CI correspondante.


## 4.20 — Tests d'abonnement et durcissement de l'environnement de production (19 décembre 2026)

- La suite HTTP vérifie désormais les validations de paiements mensuels, semestriels et annuels, le rejet d'un ancien montant, le refus d'une double validation et le traitement de deux validations concurrentes. Les tests ne génèrent pas de codes d'activation : le flux actuel active directement l'abonnement après confirmation côté administration.
- Le workflow GitHub Actions du commit a6d377f est terminé avec succès : contrôles de syntaxe/cohérence, construction du schéma PostgreSQL, isolation multi-entreprises et autorisations HTTP avec sessions réelles.
- Le déploiement Render correspondant est confirmé Live.
- L'audit des noms de variables Render a révélé que NODE_ENV était absent et qu'une variable mal orthographiée NOD_ENVE existait. NODE_ENV=production a été ajoutée pour activer explicitement le mode production, notamment les cookies de session sécurisés et la configuration TLS PostgreSQL prévue par le serveur. Le déploiement déclenché par ce changement doit être confirmé Live avant clôture.
- Les variables BREVO_API_KEY et EMAIL_FROM ne figurent pas parmi les variables directement déclarées ; les groupes Render liés doivent encore être vérifiés. Aucun secret n'a été inventé ni modifié.


## 4.21 — État vérifié de la continuité des données (19 décembre 2026)

- La base PostgreSQL `gestora-db` répond et reste sur le plan Free ; l'API Render indique une expiration le **16 janvier 2027 à 02 h 43 UTC**. Aucune conversion payante ni migration n'a été lancée.
- Le dépôt contient `scripts/backup-db.sh` : il produit un dump PostgreSQL au format custom, vérifie sa lisibilité avec `pg_restore --list` et calcule une empreinte SHA-256.
- Ce script est manuel : aucun déclenchement planifié de ce dump n'a été constaté. Il ne transfère pas non plus le fichier hors du serveur. Un fichier placé dans le système de fichiers éphémère du service Render ne constitue pas une sauvegarde durable.
- La table `backup_history` trace les exports/restaurations JSON par entreprise dans l'application ; elle ne prouve pas l'existence d'un dump PostgreSQL complet ni d'une sauvegarde gérée par le fournisseur.
- Aucun dump de production n'a été généré pendant cet audit et aucune restauration n'a été tentée. La production est restée en lecture seule pour les contrôles de base de données.
- **Actions indispensables avant le 16 janvier :** réaliser un dump complet, le copier vers un stockage indépendant et chiffré, vérifier son empreinte, restaurer une copie sur une base isolée, puis décider et tester la migration ou le maintien sur une offre durable. Ne jamais tester une restauration sur la base de production.


## 4.22 — Exposition réseau de PostgreSQL et chiffrement du transport (19 décembre 2026)

- La configuration Render actuelle de `gestora-db` contient une seule règle entrante : `0.0.0.0/0` (`everywhere`). Render confirme que cette règle autorise les connexions externes depuis toute adresse IP ; l'authentification PostgreSQL reste nécessaire, mais cette exposition augmente la surface d'attaque.
- La connexion de l'application observée pendant l'audit utilise une adresse serveur privée `10.x.x.x` et TLS 1.3 (`TLS_AES_256_GCM_SHA384`). Cela est cohérent avec le réseau privé Render.
- La documentation Render indique que les règles de liste d'autorisation concernent les connexions via l'URL externe ; les services Render dans la même région peuvent continuer à utiliser l'URL interne. Une liste vide désactive les connexions externes tout en conservant les connexions internes.
- **Correction recommandée à effectuer dans Render :** ouvrir la base `gestora-db` > Info > Networking, puis supprimer la règle `0.0.0.0/0` et enregistrer une liste vide afin de bloquer tout accès PostgreSQL externe. Ne faire cela qu'après confirmation que `DATABASE_URL` de l'application pointe bien vers l'URL interne Render ; l'adresse privée observée constitue un indice fort, mais la valeur de la variable n'a pas été exposée ni lue pendant cet audit.
- Le plan Free ne fournit pas de sauvegardes gérées par Render. Le dump manuel présent dans le dépôt est un début utile, mais il ne chiffre pas le fichier et ne le copie pas automatiquement hors de l'instance.
- La configuration TLS de l'application chiffre la connexion ; le paramètre actuel `rejectUnauthorized: false` ne vérifie toutefois pas l'identité du certificat serveur. À réévaluer séparément après validation de la chaîne de certificats Render, sans casser la connexion de production.
- Ces réglages réseau n'ont pas été modifiés par l'audit : aucun outil Render disponible dans cette session ne permettait de modifier directement la liste IP PostgreSQL. Aucun changement de production non vérifié n'a été appliqué.


## 4.23 — Volume et présence de données en production (19 décembre 2026)

- La taille de la base mesurée est d'environ **11 MB**.
- Les requêtes de comptage en lecture seule ont trouvé : 5 utilisateurs, 5 entreprises, 4 produits, 9 factures, 3 paiements de plateforme, 0 client et 0 achat.
- La base n'est donc pas vide, même si aucun utilisateur réel n'a encore été invité ou n'utilise le service selon l'état du projet. Ces enregistrements peuvent être des comptes ou données de test ; leur origine n'a pas été déterminée.
- **Conséquence :** ne pas réinitialiser, vider ou recréer la base pour préparer les sauvegardes. Conserver les données et effectuer tout test de restauration dans une base séparée.

## 4.24 — Validation CI de la branche de stabilisation (21 décembre 2026)

- La branche `ismaglobal-stabilisation-2026-12` active le déclenchement manuel du workflow et exécute les validations lors des pushes.
- Deux exécutions complètes ont réussi : push (run 50868758726) et pull request (run 50868768658).
- Pour chacune, les étapes suivantes sont confirmées réussies : installation des dépendances, contrôles syntaxiques et de cohérence, construction du schéma PostgreSQL temporaire, tests d'isolation multi-entreprises et tests HTTP des autorisations avec sessions réelles.
- Correction de l'historique : la PR #5 a ensuite été fusionnée dans `main` par squash au commit `706e90192e688e40f05834cce842cc63834a7f0f`, puis déployée sur Render (voir section 4.26).
- Cette réussite valide les scénarios couverts par le workflow ; elle ne remplace pas les tests manuels de réception d'e-mail, sauvegarde/restauration indépendante, configuration Render et recette complète sur appareils mobiles.

## 4.25 — Contrôles supplémentaires avant déploiement (21 décembre 2026)

- Extension des tests HTTP avec deux scénarios d'expiration : essai gratuit arrivé à terme et abonnement payé arrivé à échéance. Dans les deux cas, les API métier doivent répondre HTTP 402, le statut d'abonnement doit passer à `suspended`, et l'API `/api/subscription` doit rester accessible pour permettre le renouvellement.
- Les tests PostgreSQL et HTTP ont réussi sur une base éphémère GitHub Actions au commit `7ecec9761634d92a0933e06bccc62ae3ddebb187` (push et pull request). Les étapes d'installation, contrôles syntaxiques, migrations de test, isolation inter-entreprises et autorisations HTTP ont toutes terminé avec succès.
- Correction du parcours Orange Money : l'interface utilisateur et la réponse de l'API indiquent maintenant que l'abonnement est activé automatiquement après validation réelle du dépôt par l'administration. Le formulaire de code d'activation obsolète a été retiré de l'espace client ; l'ancienne route serveur reste disponible pour compatibilité, mais elle n'est plus présentée comme étape normale.
- Incrément du cache PWA de `v12` à `v13` afin que les appareils installés récupèrent les ressources corrigées.
- Aucun fichier de migration SQL n'a été modifié dans cette série de corrections. Aucun accès en écriture à la base de production n'a été effectué.
- À la date de la section 4.26, le commit final a été déployé et confirmé Live. La sauvegarde PostgreSQL indépendante reste une tâche urgente avant l'expiration annoncée du plan Free le 16 janvier 2027 ; aucun dump complet hors site n'est encore confirmé.


## 4.26 — État après fusion et déploiement de stabilisation (21 décembre 2026)

- La PR #5 a été fusionnée dans `main` par squash. Commit de production : `706e90192e688e40f05834cce842cc63834a7f0f`.
- Render a confirmé le déploiement `dep-dckn5t60tbcc73e3o2gg` au statut `live` le 21 décembre 2026 à 18:42 UTC. Le service `ismaglobal-` reste actif sur le plan Free, avec déploiement automatique depuis `main`.
- Le contrôle PostgreSQL en lecture seule après déploiement a confirmé : 5 utilisateurs, 5 entreprises, 4 produits, 11 factures et 3 paiements de plateforme. Les données n'ont pas été réinitialisées ni supprimées.
- La configuration du service expose actuellement l'application à l'adresse `https://gestion-p5z4.onrender.com`. La propriété Render `healthCheckPath` est vide alors que l'application possède déjà `GET /health`, qui vérifie une requête PostgreSQL `SELECT 1`. L'activation du health check Render sur `/health` reste à faire via le Dashboard, car aucun outil de mise à jour de ce paramètre de service n'est disponible dans cette session.
- La liste des journaux d'erreur consultée contient des erreurs historiques des déploiements antérieurs (18–19 décembre). Aucune conclusion n'est tirée de ces anciennes entrées sur l'état du dernier déploiement ; les vérifications de production doivent être datées et filtrées après chaque mise en ligne.
- Une amélioration de test ajoute un contrôle HTTP explicite de `/health` dans `scripts/test-http-access.js`. Elle sera validée par GitHub Actions sur la branche d'amélioration avant toute fusion.
- Le point de continuité reste inchangé : la base PostgreSQL Free est annoncée comme expirant le 16 janvier 2027 à 02:43 UTC. Aucun dump complet hors site ni test de restauration isolée n'est confirmé à ce stade. Ne pas attendre le 17 janvier ; réaliser la sauvegarde et la migration ou le renouvellement au plus tard le 15 janvier, sans opération destructive sur la base actuelle.


## 4.27 — Mise à jour des flux de stock, caisse et sauvegarde (23 décembre 2026)

Cette section complète les constats historiques du 19 au 21 décembre. Les éléments ci-dessous ont été ajoutés sur `main`, les migrations ont été observées comme appliquées sur PostgreSQL Render et le service web a été confirmé `Live`. Cela ne remplace pas une recette manuelle de l'interface sur téléphone.

### Réceptions et coûts de stock
- Migration 023 : ajout de `purchase_items.quantity_received` et d'une table de clés d'idempotence pour les réceptions.
- Un achat reste distinct de l'entrée en stock. La route de réception relie les quantités au bon achat, autorise les livraisons partielles, refuse les quantités supérieures au solde à recevoir et crée un lot séparé par réception.
- Les réceptions répétées avec la même clé de requête ne doublent pas le stock. Les lots enregistrent le coût, la référence de livraison et la date d'expiration éventuelle.
- Les ventes rapides et les factures consomment les lots selon FEFO et enregistrent désormais un coût unitaire moyen pondéré issu des lots réellement consommés. Les anciennes ventes conservent leur coût historique enregistré ; elles ne sont pas recalculées rétroactivement.
- La valorisation du stock s'appuie sur les quantités restantes et coûts des lots, avec un repli sur le coût produit pour les produits historiques sans lot.
- L'écran Inventaire permet de saisir une date d'expiration lors d'un ajustement positif et affiche les types de mouvements en français.
- Les tests CI vérifient une réception partielle, la répétition idempotente, la réception du solde, le refus d'un sur-reçu et l'isolation d'un achat appartenant à une autre entreprise.

### Sauvegarde et restauration
- Les exports JSON d'entreprise incluent maintenant `stock_lots`.
- La restauration tient compte des dépendances produit, achat, utilisateur et lot, et réinitialise la séquence des identifiants de lots.
- Le test HTTP CI vérifie la présence de `stock_lots` dans l'archive exportée.
- Les clés temporaires de réception ne sont pas restaurées : elles servent à empêcher les doublons de requêtes, pas à reconstituer l'historique métier.

### Caisse, paiements fournisseurs et dépenses
- Migration 024 : ajout du mode de paiement et du lien facultatif à une session de caisse pour les dépenses et les règlements fournisseurs.
- Les paiements espèces lors d'un achat, les règlements fournisseurs en espèces et les dépenses en espèces créent une sortie de caisse dans la session ouverte.
- Les paiements non espèces restent identifiés par leur mode de règlement et ne diminuent pas le solde espèces.
- Un paiement ou une dépense en espèces est refusé lorsqu'aucune caisse n'est ouverte.
- Les avances fournisseurs sont séparées de la dette restante dans l'affichage des soldes.
- Les tests CI vérifient les sorties espèces, l'absence de sortie pour Orange Money et l'affichage d'une avance fournisseur.

### Autres corrections
- La numérotation des nouvelles références produits commence à `002` pour les entreprises existantes et nouvelles, sans renuméroter les références déjà attribuées.
- Les principaux montants saisis (factures, achats, paiements, dépenses et caisse) sont validés comme nombres entiers ; les dépassements de total ne sont plus silencieusement plafonnés.
- Le lien « Mot de passe oublié ? » ouvre maintenant le parcours de récupération existant. L'inscription directe sans code e-mail est conservée conformément à la décision produit ; la récupération du mot de passe continue d'utiliser un OTP.
- L'option de réinitialisation des données opérationnelles de l'entreprise est distincte de la suppression de l'espace entreprise. Elle reste réservée au propriétaire, demande le nom exact, le mot de passe actuel et `REINITIALISER`, et conserve les comptes, paramètres, abonnement, sauvegardes et journaux d'audit. Aucune réinitialisation de la base de production n'a été exécutée pendant ces travaux.

### Validation observée
- GitHub Actions : les exécutions 327, 328 et 334 ont terminé avec succès. Elles couvrent les contrôles syntaxiques, le schéma PostgreSQL temporaire, l'isolation inter-entreprises, les permissions HTTP, les réceptions partielles/idempotentes, les paiements espèces et les avances fournisseurs.
- Render : le service web a été confirmé `Live` après application des migrations 023 et 024 ainsi que de la migration de démarrage des références produits à 002.
- Aucun test destructif n'a été exécuté sur les données réelles de l'entreprise. Aucun export ou dump n'a été restauré sur la base de production.

### Risques de production toujours ouverts
- La base Render Free affiche toujours une expiration au **16 janvier 2027 à 02 h 43 UTC**. La migration ou le changement de plan et une sauvegarde indépendante vérifiée restent urgents.
- La liste IP PostgreSQL est toujours `0.0.0.0/0`. Elle doit être restreinte après confirmation de l'utilisation de l'URL interne par l'application et des besoins d'accès externe.
- Le champ Render `healthCheckPath` reste vide alors que `/health` fonctionne. Le renseigner dans le Dashboard Render.
- La configuration Brevo et la réception réelle des e-mails de récupération n'ont pas été vérifiées dans cette série.
- Les parcours de navigateur et la recette visuelle sur Samsung A16 restent à tester avec le propriétaire connecté.
