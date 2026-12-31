# Test de capacité ISMAGLOBAL (environnement isolé uniquement)

## État constaté lors de l'audit
- PostgreSQL de test observé : environ 15 Mo, 10 lignes produits estimées et 55 tables publiques à la date de l'audit.
- Paramètres PostgreSQL observés : max_connections=100 ; 10 connexions actives au moment de la mesure.
- Le pool Node.js est configuré avec max=10 par instance.
- Des index multi-entreprises existent notamment sur products(company_id), product_variants(company_id, product_id, active), invoices(company_id, created_at), invoice_items(company_id, product_id), purchase_items(company_id, product_id), stock_movements(company_id, product_id) et stock_lots(company_id, product_id, expires_at, received_at).
- Les tests CI valident plusieurs règles fonctionnelles, d'isolation et d'autorisation ; ils ne mesurent pas la capacité réelle sous charge.
- Aucune preuve de capacité à 1 000 utilisateurs simultanés ni à 100 000 produits par entreprise n'est acquise avant exécution et analyse des tests décrits ici.

## Règle de sécurité
Ne jamais lancer le test de charge contre la production, ni contre une base contenant des données réelles. Utiliser une instance de préproduction et une base jetable dédiée. Le script refuse l'URL de production connue et exige ALLOW_LOAD_TEST=true. Ne jamais utiliser un cookie ou un compte de production.

## Préparer la cible
1. Créer une préproduction isolée à partir du code de main, avec sa propre base PostgreSQL jetable.
2. Générer des entreprises et produits synthétiques : 10k, 25k, 50k puis 100k produits par entreprise. Mesurer les tables, index et opérations associées.
3. Créer jusqu'à 1 000 comptes/sessions de test distincts dans cette préproduction. Récupérer les cookies de session de test correspondants ; les conserver comme secrets et ne jamais les publier dans le dépôt.
4. Définir LOAD_TEST_PATHS uniquement avec des endpoints GET de lecture réellement présents et vérifiés. Commencer par /api/me ; ajouter les routes produits, stock, factures et achats après validation de leurs chemins exacts.
5. Commencer par 100 VU, puis 250, 500, 750 et enfin 1 000. Arrêter et analyser chaque palier si les seuils sont dépassés ou si la préproduction devient instable.

## Test PostgreSQL isolé dans GitHub Actions

Le workflow `.github/workflows/capacity-postgres.yml` crée une base PostgreSQL éphémère dans le runner GitHub. Il ne se connecte jamais à Render et n'utilise aucune donnée de production.

Pour le lancer : GitHub → Actions → **Test de capacité PostgreSQL isolé** → Run workflow. Choisir le nombre d'entreprises synthétiques (1, 2, 5 ou 10), le nombre de produits par entreprise (10 000 à 100 000) et le nombre de clients PostgreSQL concurrents (10 à 80). Les résultats `capacity-results.txt` sont conservés comme artefact pendant 14 jours.

Le workflow mesure la lecture paginée indexée, l'agrégation complète par entreprise et un scénario SQL synthétique de mouvements de stock concurrents. Il vérifie aussi la cohérence du stock, l'absence de stock négatif et l'idempotence d'une clé de mouvement.

**Limite :** le plafond de 80 connexions est volontaire pour rester dans les ressources du runner. Ce test mesure PostgreSQL seul ; il ne simule ni 1 000 utilisateurs HTTP ni l'environnement Render.

## Test HTTP progressif jusqu'à 1 000 sessions

Le script `scripts/load-test.js` est un test HTTP en lecture seule. Le profil `full` augmente progressivement la charge par paliers de 100, 250, 500, 750 puis 1 000 utilisateurs virtuels (VU), maintient le palier de 1 000 pendant 3 minutes, puis redescend. Durée totale approximative : 21 minutes.

Exemple de préparation sur une machine disposant de k6 :

```bash
export ALLOW_LOAD_TEST=true
export LOAD_TEST_BASE_URL="https://URL-DE-PREPRODUCTION"
export LOAD_TEST_PATHS="/api/me"
# LOAD_TEST_COOKIES doit contenir un tableau JSON de 1 000 cookies de session de test distincts.
export LOAD_TEST_COOKIES='["ismaglobal.sid=SESSION_TEST_001","ismaglobal.sid=SESSION_TEST_002"]'
export LOAD_TEST_PROFILE=full
k6 run scripts/load-test.js
```

L'exemple ci-dessus n'illustre que la forme du tableau : le profil complet exige réellement 1 000 sessions distinctes. Les cookies sont des secrets ; ne pas les inscrire dans un fichier suivi par Git ni les partager dans une conversation. Le test actuel utilise des requêtes GET uniquement : il ne crée pas de ventes et ne modifie pas les stocks. Un test avec sessions distinctes mesure une charge de lecture multi-session, mais ne valide pas à lui seul les parcours métier complets ni les écritures concurrentes.

Le profil de fumée, sans `LOAD_TEST_PROFILE=full`, est limité à 10 VU et peut utiliser `LOAD_TEST_COOKIE` avec une seule session de test.

## Seuils initiaux de validation
- Taux d'erreur HTTP inférieur à 1 %.
- p95 inférieur à 1 seconde et p99 inférieur à 2,5 secondes sur les endpoints de lecture sélectionnés.
- Aucun 5xx, aucune saturation durable du pool et aucune file d'attente qui croît continuellement.
- Suivre CPU/RAM, connexions, attente du pool, requêtes lentes, verrous, autovacuum et taille des index pendant et après chaque palier.

Ces seuils sont des objectifs de départ, pas une garantie universelle. Un palier n'est validé que si les seuils sont respectés pendant toute sa durée et après vérification des métriques.

## Points à mesurer avant toute augmentation d'infrastructure
- Le pool max=10 est un réglage par instance : ne pas simplement l'augmenter sans calculer le budget global des connexions PostgreSQL.
- Vérifier pagination serveur, filtrage par company_id et index avec EXPLAIN (ANALYZE, BUFFERS) sur des volumes représentatifs.
- Tester les transactions réelles de vente, réception et annulation sur des routes HTTP de préproduction avec une base jetable, puis vérifier le grand livre de stock.
- Prévoir sauvegardes restaurables, surveillance, rétention et procédure de montée en capacité avant le lancement.

## Ce que ces tests ne prouvent pas
Les tests de lecture ne valident pas à eux seuls les écritures concurrentes, paiements, emails, commandes marketplace, annulations ni la résistance à une panne. Le test SQL de stock est synthétique et ne prouve pas que toutes les routes applicatives utilisent le même mécanisme. La capacité de 1 000 utilisateurs et 100 000 produits par entreprise reste à démontrer par les résultats réels des tests et les métriques de l'environnement.
