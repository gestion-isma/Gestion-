GESTORA
Plateforme web de gestion commerciale multi-entreprises (première base fonctionnelle).
Fonctionnalités de cette première version
Création d'un espace entreprise et connexion par e-mail/mot de passe.
Mots de passe hachés avec bcrypt.
Séparation des données par entreprise.
Tableau de bord.
Gestion simple des produits et du stock.
Création de factures avec plusieurs lignes et prix de vente modifiable.
Déduction du stock à la validation d'une vente.
Liste des factures récentes.
Interface responsive, installable comme PWA (manifest + service worker).
Lancer en local
Installer Node.js 20 ou plus.
Ouvrir un terminal dans le dossier du projet.
Exécuter npm install.
Exécuter npm start.
Ouvrir http://localhost:3000.
Déploiement
Le dépôt GitHub contient le code source, mais GitHub Pages ne peut pas exécuter le serveur Node.js ni la base de données. Déployer le projet sur un hébergeur Node.js (par exemple Render ou Railway), connecter le dépôt GitHub, puis définir :
Build command : npm install
Start command : npm start
Configurer un stockage persistant pour le dossier data/ sur l'hébergeur, sinon la base SQLite peut être perdue lors de certains redéploiements.
Variables d'environnement facultatives :
SESSION_SECRET : longue valeur secrète aléatoire.
PORT : port fourni par l'hébergeur.
À savoir
Ceci est une première version de démarrage, pas encore un logiciel comptable certifié ni un produit prêt pour une exploitation commerciale à grande échelle. Avant utilisation réelle, il faudra ajouter notamment : validation d'e-mail, récupération de mot de passe, limitation des tentatives de connexion, gestion complète des rôles et permissions, sauvegardes automatisées, journal d'audit, TVA, paiements partiels, fournisseurs/achats/livraisons/dépenses et tests de sécurité.
