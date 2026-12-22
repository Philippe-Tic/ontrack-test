# Notes pour le jeu

Idées et constats relevés pendant le test technique, à reprendre au moment de concevoir le vrai jeu. Le code du test est jetable, ces notes ne le sont pas.

## Temps de réflexion avant la réponse

*Relevé le 22 décembre 2026, en testant `/ordinateur`.*

Dans le test, la musique joue 30 s puis s'arrête, et le titre peut être révélé aussitôt. Ça ne laisse pas vraiment le temps de réfléchir au lien avec le thème.

À penser : une phase de réflexion entre la fin de l'écoute et la réponse, par exemple 30 s, avec un compte à rebours. Questions ouvertes :

- La durée est-elle fixe, réglable par partie, ou différente selon la difficulté ?
- La musique se tait-elle pendant la réflexion, ou un court extrait repasse-t-il en boucle ?
- Sur téléphone, que se passe-t-il pendant ce temps : le téléphone reste face contre la table, ou on le relève seulement à la fin ?
- Peut-on réécouter pendant la réflexion, et si oui, combien de fois ?

Décision du 22 décembre 2026 : relever le téléphone pendant la lecture révèle le titre, c'est voulu.

## Sur iPhone, l'app Spotify disparaît de la liste des appareils

*Constaté le 22 décembre 2026, en testant `/telephone` sur iPhone.*

Le capteur, le retournement et le maintien de l'écran fonctionnent. Mais l'iPhone n'apparaît dans `GET /me/player/devices` que si l'app Spotify est éveillée. On ouvre Spotify, on revient sur la page, et le lancement marche pendant quelques secondes seulement : ensuite iOS endort l'app, et l'iPhone sort de la liste. La page ne peut alors plus lancer de son sur le téléphone.

Pendant une lecture, iOS garde l'app éveillée. Le problème se pose donc entre deux manches : après la pause, l'app s'endort.

Écarté : enchaîner sur un morceau de silence pour garder l'app éveillée. C'est du bricolage, ça consomme de la batterie et l'écran verrouillé affiche ce morceau.

Mesure du 22 décembre 2026, 13:14 : après une simple ouverture de Spotify, sans lecture, l'iPhone apparaît dès que Spotify est au premier plan et disparaît environ 10 s plus tard (entre 5 et 15 s, surveillance toutes les 5 s).

Mesure du 22 décembre 2026, 13:15 : après une manche (lecture de 30 s puis pause par la page), l'iPhone disparaît moins de 6 s après la pause. Chaque manche demande donc de rouvrir Spotify : en web, on ne peut pas enchaîner des manches sur iPhone.

Dans la même manche, l'API a annoncé une position partie du début (215 ms au lieu de 45 000, puis 2 282 ms deux secondes après), alors qu'à l'oreille le passage semblait bon. Sur iPhone, `progress_ms` paraît donc faux juste après le lancement : les mesures d'écart de position n'y sont pas fiables, il faut juger à l'oreille ou sur la barre de progression de Spotify. À confirmer. Un recalage (`PUT /me/player/seek`) existe sur la page, décoché par défaut. Le délai tenait la cible (environ 700 ms entre l'ordre et la lecture confirmée).

La page `/telephone` note dans le journal l'apparition et la disparition des smartphones, à 5 s près. À refaire sur Android, où le comportement est peut-être différent.

Conséquence selon le brief : c'est le cas « le téléphone disparaît de la liste en cours de partie », qui mène vers un emballage Capacitor pour le téléphone. Mais la doc Spotify montre que Capacitor ne règle pas tout sur iOS :

- Le SDK iOS demande que la musique joue au moment de la connexion, sinon Spotify est endormi en arrière-plan ([FAQ du SDK iOS](https://github.com/spotify/ios-sdk)).
- Pour relancer la lecture après une pause, l'app doit basculer vers Spotify (« an app switch is required to resume playback ») : l'app Spotify passe au premier plan un instant ([cycle de vie, SDK iOS](https://developer.spotify.com/documentation/ios/concepts/application-lifecycle)).
- Sur Android, une app connectée empêche Spotify de s'arrêter, même sans lecture ([cycle de vie, SDK Android](https://developer.spotify.com/documentation/android/tutorials/application-lifecycle)).
- La FAQ Hitster conseille, en cas de déconnexions répétées, de passer en mode « Previews » (extraits) ([FAQ Hitster](https://hitstergame.com/en-ae/faq-v3/)).

Le retournement règle la question du titre pendant la bascule : le téléphone est face contre la table quand Spotify passe au premier plan, personne ne voit l'écran.

Questions pour un prototype natif, et décisions du 22 décembre 2026 :
- Spotify rend-il la main à On Track après la bascule ? Pas bloquant : à vérifier plus tard. Au pire, le joueur revient lui-même sur On Track.
- La bascule part-elle sans toucher l'écran, téléphone retourné ? (En natif, a priori oui. Dans Safari, ouvrir Spotify exige un geste et une confirmation : impossible au retournement.)
- Délai : jugé bon.
- Mode de repli sans Spotify (extraits, comme Hitster) : à prévoir, à faire bien plus tard.
