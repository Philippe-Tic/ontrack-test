# Brief : test technique de la lecture Spotify

22 décembre 2026 · Philippe

Ce test dit en une ou deux soirées si une page web peut lancer un morceau Spotify au bon passage, titre caché, sur téléphone et sur ordinateur. Il se donne tel quel à Claude Code.

## Stack

On part en web, avec TanStack Start : une seule base de code pour le téléphone et l’ordinateur, et aucun coût de départ. Le natif ne sert que si le test montre que le pilotage par l’API web ne tient pas sur iPhone.

| Option | Comment le son est lancé sur téléphone | Ce que ça coûte | Verdict |
| --- | --- | --- | --- |
| Web (TanStack Start) | La page pilote l’app Spotify par l’API web. Sur ordinateur, lecteur intégré (Web Playback SDK). | Rien de plus. Il faut juste une adresse HTTPS pour tester sur téléphone. | Point de départ |
| Capacitor | La même page dans une app native, plus un plugin qui appelle le SDK Spotify natif (App Remote). | Le plugin est à écrire en Swift et Kotlin. Compte Apple Developer (99 € par an) pour TestFlight. | Repli si le web ne tient pas : on garde toute l’interface |
| Expo | SDK Spotify natif, comme Hitster. | Interface à réécrire en React Native, module natif à écrire, une deuxième base pour l’ordinateur. Même compte Apple. | Seulement pour une vraie app de store, qui demanderait de toute façon l’accord de Spotify |
| React Native sans Expo | Pareil qu’Expo. | Pareil, avec la configuration native à la main. | Non : Expo fait la même chose plus simplement |

Dans les deux options natives, c’est le SDK Spotify qui fait le travail, pas le framework. Comme l’écran ordinateur reste en web, Capacitor réutilise l’interface et coûte moins cher qu’Expo.

## Ce qu’on construit

Trois pages sans design, avec un journal d’événements horodatés affiché en bas de chacune. Une liste de 5 morceaux en dur sert de jeu de test, chacun avec son ID Spotify et sa position de départ.

1. **`/connexion`** : connexion Spotify, puis affichage de l’utilisateur, du jeton, de sa date d’expiration et de la liste des appareils (`GET /me/player/devices`), avec un bouton pour la rafraîchir. Si le téléphone n’apparaît pas, un bouton ouvre l’app Spotify (lien `spotify:`) pour la réveiller.
2. **`/telephone`** : on choisit un morceau, on touche « Prêt » (ce geste débloque le capteur d’orientation et le maintien de l’écran allumé). Poser le téléphone face contre la table lance la lecture sur l’app Spotify du téléphone, à la position prévue. La page met la musique en pause après 30 s. Relever le téléphone affiche le titre. Un bouton « Lancer sans retourner » fait la même chose après 3 s de compte à rebours.
3. **`/ordinateur`** : le lecteur intégré (Web Playback SDK) s’enregistre comme appareil, puis les boutons Lire, Réécouter et Pause pilotent la lecture à la position prévue, titre masqué.

## Détails techniques

**App Spotify.** Une app en mode développement, créée par un compte Premium : un seul Client ID, 5 comptes autorisés au maximum, à inscrire dans le tableau de bord avant le test.

**Connexion**

- Flux Authorization Code avec PKCE, entièrement côté navigateur pour ce test : pas de secret, pas de serveur.
- Scopes : `user-read-playback-state`, `user-modify-playback-state`, `streaming`, `user-read-email`, `user-read-private`.
- Adresse de retour : Spotify refuse `localhost`. Sur ordinateur, `http://127.0.0.1:<port>`. Sur téléphone, une adresse HTTPS (tunnel cloudflared ou déploiement de prévisualisation), obligatoire de toute façon pour le capteur et le maintien de l’écran.
- Rafraîchir le jeton avant son expiration (1 h).

**Appels API**

- Lancer : `PUT /me/player/play?device_id=<id>` avec `{"uris": ["spotify:track:<id>"], "position_ms": 72000}`.
- Arrêter : `PUT /me/player/pause?device_id=<id>`, 30 s après la confirmation de lecture, pas après l’envoi de l’ordre.
- Mesurer : `GET /me/player` pour lire `progress_ms` et calculer le décalage réel.
- En mode développement, le profil ne dit plus si le compte est Premium : on le détecte à l’erreur renvoyée par la lecture.

**Retournement du téléphone**

- Sur iPhone, `DeviceOrientationEvent.requestPermission()` doit être appelé dans le geste « Prêt ».
- Face contre la table : `|beta|` au-dessus de 150° pendant 400 ms. Relevé : `|beta|` sous 60°. Afficher les valeurs brutes pour régler ces seuils sur les deux systèmes.

**Écran allumé** : `navigator.wakeLock.request('screen')` dans le geste « Prêt », redemandé à chaque retour de visibilité. Sans lui, la page s’endort et ne peut plus arrêter la musique.

**Lecteur intégré (ordinateur)** : charger `https://sdk.scdn.co/spotify-player.js`, créer un `Spotify.Player`, récupérer son `device_id` à l’événement `ready`, appeler `activateElement()` dans un clic, puis utiliser les mêmes appels API avec ce `device_id`.

## Protocole de test

Chaque vérification se fait sur un iPhone, un téléphone Android et un ordinateur. Les cibles sont des propositions, à ajuster après une première partie. Les colonnes de résultats sont à remplir pendant le test.

| Vérification | Cible | iPhone | Android | Ordinateur |
| --- | --- | --- | --- | --- |
| L’appareil apparaît dans la liste après ouverture de Spotify | Oui |  |  |  |
| Il y est encore après 10 min, puis 30 min, Spotify en arrière-plan | Oui |  |  |  |
| Délai entre l’ordre et le premier son | Moins de 1,5 s |  |  |  |
| Écart entre la position demandée et la position réelle | Moins de 1 s |  |  |  |
| Retournement détecté, sans faux départ | 10 essais sur 10 |  |  |  |
| Lecture qui continue écran verrouillé | Oui |  |  |  |
| Pause en fin de passage, téléphone retourné | 10 essais sur 10 |  |  |  |
| Titre jamais visible avant la révélation (écran verrouillé, notifications) | Oui |  |  |  |
| 7 morceaux enchaînés sans reconnexion | Oui |  |  |  |

## Décision

- **On reste en web** si toutes les cibles sont tenues sur iPhone et sur ordinateur. Android peut garder de petits défauts.
- **On ajoute un emballage Capacitor pour le téléphone** si le téléphone disparaît de la liste des appareils en cours de partie, ou si le délai dépasse 3 s de façon répétée. Le SDK natif parle directement à l’app Spotify, sans passer par la liste des appareils.
- **On revoit le geste** si seul le retournement pose problème : le compte à rebours devient le mode par défaut.
- **On garde le lecteur intégré pour l’ordinateur** dans tous les cas, sauf échec complet.

## Hors périmètre

Pas de base de données, pas de génération par IA, pas de recherche de morceaux, pas de comptes joueurs, pas de design. À noter pour la suite : en mode développement, la recherche Spotify renvoie 10 résultats au plus par appel.

## Sources

- [Spotify, guide de migration de février 2026 (mode développement)](https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide)
- [Spotify, mise à jour sur l’accès développeur (6 février 2026)](https://developer.spotify.com/blog/2026-02-06-update-on-developer-access-and-platform-security)
- [FAQ Hitster, lecture de la musique](https://hitstergame.com/en-ae/faq-v3/)
