# On Track : test technique

## Contexte

On Track est un jeu musical en préparation : on écoute un morceau Spotify, titre caché, et on trouve le lien avec un thème. Ce dépôt n'est PAS le jeu. C'est un test technique jetable, qui doit répondre à une seule question : une page web peut-elle lancer un morceau Spotify au bon passage, titre caché, sur téléphone et sur ordinateur ?

Tout est décrit dans `docs/brief-test-spotify.md`. Lis-le avant de proposer quoi que ce soit.

## Règles

- Réponds et commente en français.
- Stack : TanStack Start, TypeScript. Pas de base de données, pas de design, pas de bibliothèque d'interface. Du HTML simple suffit.
- Initialise le projet dans ce dossier sans écraser les fichiers déjà présents (`docs/`, `README.md`, `CLAUDE.md`, `PROMPT.md`, `.env.example`).
- Ajoute `.env` au `.gitignore`.
- Connexion Spotify : flux Authorization Code avec PKCE, côté navigateur. Jamais de Client Secret dans le code.
- Le serveur de développement tourne sur `http://127.0.0.1:3000`. Spotify refuse `localhost` comme adresse de retour.
- Variables d'environnement : `VITE_SPOTIFY_CLIENT_ID` et `VITE_SPOTIFY_REDIRECT_URI`.
- Les morceaux de test vivent dans un seul fichier `tracks.ts`, facile à modifier, construit à partir de `docs/morceaux-de-test.md`.
- Chaque page affiche en bas un journal d'événements horodatés à la milliseconde : ordres envoyés, réponses de l'API, valeurs du capteur, changements de visibilité.
- Construis une page à la fois, dans cet ordre : `/connexion`, `/ordinateur`, `/telephone`. Arrête-toi après chaque page pour que je teste.

## Ce qu'il ne faut pas faire

- Pas de génération par IA, pas de recherche de morceaux, pas de comptes joueurs.
- Pas d'optimisation ni d'architecture pour la suite : ce code sera jeté.
