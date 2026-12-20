# ISMAGLOBAL — application Android native

Ce projet Android natif est connecté au site de production existant : https://gestion-p5z4.onrender.com

## État actuel
- Interface native Jetpack Compose.
- Connexion via `POST /api/login` du site.
- Session serveur par cookie HTTP-only (conservée en mémoire pendant l'exécution de l'application).
- Tableau de bord natif via `GET /api/dashboard`.
- Déconnexion via `POST /api/logout`.
- Les permissions, l'abonnement et l'isolation des entreprises restent contrôlés par le backend existant.

## Limites connues de cette première fondation
- La session mobile est en mémoire : après fermeture complète du processus Android, l'utilisateur devra se reconnecter. Une persistance sécurisée basée sur Android Keystore sera ajoutée avant la version de production.
- Les autres modules métier ne sont pas encore implémentés dans l'interface native.
- Cette version n'est pas encore prête pour Google Play.

## Construire
Le workflow GitHub Actions `Android native build` génère un APK de débogage pour vérification technique. La publication nécessite ensuite une clé de signature privée, les tests de sécurité et la validation des parcours métier.

Ne jamais ajouter une clé de signature, un mot de passe ou une URL de base de données au dépôt.
