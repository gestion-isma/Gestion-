# Test de capacité ISMAGLOBAL (environnement isolé uniquement)

## État constaté lors de l'audit
- PostgreSQL de test actuel : environ 15 Mo, 10 lignes produits estimées, 55 tables publiques.
- Paramètres PostgreSQL observés : max_connections=100 ; 10 connexions actives au moment de la mesure.
- Le pool Node.js est configuré avec max=10 par instance.
- Des index multi-entreprises existent notamment sur products(company_id), product_variants(company_id, product_id, active), invoices(company_id, created_at), invoice_items(company_id, product_id), purchase_items(company_id, product_id), stock_movements(company_id, product_id) et stock_lots(company_id, product_id, expires_at, received_at).
- Les tests CI existants valident syntaxe, schéma, isolation inter-entreprises et autorisations HTTP ; ils ne mesurent pas les performances sous charge.
- Aucune preuve de capacité à 500 utilisateurs / 50 millions de produits n'existe encore.

## Règle de sécurité
Ne jamais lancer le test de charge contre la production, ni contre une base contenant des données réelles. Utiliser une instance de préproduction et une base jetable dédiée. Le script refuse explicitement l'URL de production connue et exige ALLOW_LOAD_TEST=true.

## Préparer la cible
1. Créer une préproduction isolée à partir du code de main.
2. Utiliser une base PostgreSQL de test distincte, sans données clients réelles.
3. Créer des entreprises synthétiques et des jeux de données progressifs : 10k, 25k, 50k puis 100k produits par entreprise. Mesurer la taille des index et le volume des tables associées.
4. Créer un compte de test dédié, ouvrir une session dans la préproduction et récupérer la valeur du cookie de session depuis le navigateur de test. Ne jamais copier un cookie de production.
5. Définir LOAD_TEST_PATHS avec les seuls endpoints GET de lecture réellement présents et vérifiés dans cette version. Commencer par /api/me ; ajouter les endpoints produits, stock, factures et achats après validation de leurs chemins exacts.

## Test PostgreSQL isolé dans GitHub Actions

Le workflow `.github/workflows/capacity-postgres.yml` crée une base PostgreSQL éphémère dans le runner GitHub. Il ne se connecte jamais à Render et n'utilise aucune donnée de production.

Pour le lancer : GitHub → Actions → **Test de capacité PostgreSQL isolé** → Run workflow. Choisir le nombre d'entreprises synthétiques (1, 2, 5 ou 10), le nombre de produits par entreprise (10 000 à 100 000) et le nombre de clients PostgreSQL concurrents (10 à 80). Les résultats `capacity-results.txt` sont conservés comme artefact pendant 14 jours.

Le workflow effectue deux mesures distinctes de 30 secondes chacune :
- **Lecture paginée** : récupère 50 produits d'une entreprise en s'appuyant sur l'index (company_id, id), ce qui représente une lecture de liste.
- **Agrégation complète** : calcule le nombre de produits et le stock total d'une entreprise, ce qui mesure une opération plus lourde sur tout son catalogue.

Le fichier de résultat inclut aussi le volume par entreprise, la taille de la table et de ses index, le plan EXPLAIN de la lecture paginée, les transactions par seconde et les latences rapportées par pgbench, ainsi qu'un indicateur de cache PostgreSQL.

La limite de 80 connexions est volontaire pour rester dans les ressources du runner. Ce test mesure uniquement PostgreSQL avec des données synthétiques ; il ne simule ni 500 utilisateurs HTTP ni le comportement de Render. Il constitue une première mesure reproductible, sans frais Render et sans risque pour les données réelles.

## Test de concurrence des mouvements de stock

Le workflow isolé exécute aussi un scénario synthétique sur un produit de test : ventes (sorties), réceptions (entrées) et retours/annulations (entrées) sont lancés simultanément par pgbench. Une fonction SQL de test applique chaque mouvement dans une transaction, protège le stock contre les valeurs négatives et utilise une clé unique pour empêcher le double traitement d'une même demande. À la fin, le workflow compare le stock au solde initial plus la somme du journal et vérifie qu'une clé répétée ne débite pas deux fois.

**Limite importante :** ce scénario valide les propriétés de concurrence de ce modèle SQL isolé. Il ne prouve pas encore que toutes les routes HTTP de l'application utilisent exactement ce mécanisme. Un test d'intégration sur les véritables routes de vente, réception et annulation, avec une base de préproduction jetable, reste nécessaire.

## Exécution k6
Installer k6 sur une machine de test, puis :

```bash
export ALLOW_LOAD_TEST=true
export LOAD_TEST_BASE_URL="https://URL-DE-PREPRODUCTION"
export LOAD_TEST_COOKIE="ismaglobal.sid=COOKIE_DE_SESSION_DE_TEST"
export LOAD_TEST_PATHS="/api/me"
# Première étape : test de fumée
k6 run scripts/load-test.js

# Montée à 500 utilisateurs virtuels (uniquement sur préproduction)
export LOAD_TEST_PROFILE=full
k6 run scripts/load-test.js
```

Le profil complet monte progressivement à 500 VUs, maintient la charge et redescend. Le scénario n'effectue que des GET, ne crée aucune vente et ne modifie aucun stock. Pour tester les routes métier, renseigner LOAD_TEST_PATHS après vérification de chaque route.

## Critères de validation initiaux
- Taux d'erreur HTTP inférieur à 1 %.
- p95 inférieur à 1 seconde et p99 inférieur à 2,5 secondes pour les endpoints de lecture sélectionnés.
- Aucun 5xx, aucune saturation durable du pool, aucune croissance continue de la file d'attente.
- Vérifier CPU/RAM, connexions, temps d'attente des connexions, requêtes lentes, verrous, autovacuum et taille des index pendant et après le test.

Ces seuils sont des objectifs de départ, pas une garantie universelle. Les résultats doivent être comparés par endpoint et par taille de jeu de données.

## Points à corriger/mesurer avant d'augmenter les ressources
- Le pool max=10 est un réglage par instance : ne pas simplement l'augmenter sans calculer le budget global de connexions PostgreSQL.
- Contrôler que les listes produits sont paginées côté serveur et que les recherches filtrent par company_id.
- Examiner les plans EXPLAIN (ANALYZE, BUFFERS) sur des données représentatives ; ne pas ajouter d'index au hasard.
- Mesurer les transactions de vente/réception simultanées et la cohérence du stock avec un test d'écriture distinct, isolé et réinitialisable. Le script fourni ici reste volontairement en lecture seule.
- Prévoir sauvegardes restaurables, surveillance, politique de rétention et procédure de montée en gamme avant le lancement.

## Ce que ce test ne prouve pas
Le test de lecture seul ne valide pas les écritures concurrentes, les paiements, les emails, les commandes marketplace, la cohérence des annulations ni la résistance à une panne. Ces tests nécessitent un scénario dédié et une base jetable.
