# On Track : test technique de la lecture Spotify

Ce dossier sert à préparer le test, avant de lancer Claude Code. Le brief complet est dans `docs/brief-test-spotify.md`.

## 1. Créer l'app Spotify (compte Premium)

1. Va sur https://developer.spotify.com/dashboard et clique sur « Create app ».
2. Donne un nom (par exemple « On Track test ») et une description, accepte les conditions, enregistre.
3. Dans l'app, ouvre « Basic Information », puis « Edit » à côté de « App details ».
4. Dans « Redirect URIs », ajoute `http://127.0.0.1:3000/callback`.
5. Dans « User Management », ajoute l'email de ton compte Spotify, puis ceux des amis testeurs (5 comptes au maximum).
6. Copie le Client ID.

## 2. Remplir les fichiers

1. Copie `.env.example` en `.env` et colle ton Client ID.
2. Remplis `docs/morceaux-de-test.md` avec 5 morceaux : dans Spotify, Partager → Copier le lien, puis la position de départ du passage.

## 3. Lancer Claude Code

1. Ouvre un terminal dans ce dossier et lance `claude`.
2. Passe en mode plan (Maj+Tab).
3. Colle le contenu de `PROMPT.md`.

Ouvre toujours l'app à l'adresse `http://127.0.0.1:3000`, jamais `localhost` : sinon la connexion Spotify se perd au retour.

## 4. Pour tester sur téléphone (page `/telephone`)

Le téléphone a besoin d'une adresse HTTPS, pour la connexion Spotify, le capteur d'orientation et le maintien de l'écran allumé.

- **Le plus simple : Vercel.** L'adresse reste la même d'un déploiement à l'autre. Ajoute `https://<ton-projet>.vercel.app/callback` dans les Redirect URIs, et la même adresse dans le `.env` de Vercel.
- **Sinon : un tunnel** (`cloudflared tunnel --url http://127.0.0.1:3000`). L'adresse change à chaque lancement, il faut donc la redéclarer chez Spotify à chaque fois.

Avant chaque test, ouvre l'app Spotify sur le téléphone pour qu'il apparaisse comme appareil.

## 5. Noter les résultats

Remplis le tableau « Protocole de test » du brief pendant les essais, sur iPhone, Android et ordinateur. La section « Décision » dit quoi faire selon les résultats.
