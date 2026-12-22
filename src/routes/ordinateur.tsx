// /ordinateur : le lecteur intégré (Web Playback SDK) devient un appareil Spotify,
// puis Lire / Réécouter / Pause pilotent la lecture à la position prévue, titre masqué.
import { useEffect, useRef, useState } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import { Journal, log } from '../lib/journal'
import { getAccessToken, lireJeton, spotifyFetch, surveillerJeton } from '../lib/spotify'
import { tracks, uri } from '../tracks'

export const Route = createFileRoute('/ordinateur')({
  ssr: false,
  component: Ordinateur,
})

const DUREE_PASSAGE_MS = 30_000

// Types minimaux du SDK (chargé depuis sdk.scdn.co, pas de paquet npm)
type EtatSdk = {
  paused: boolean
  position: number
  duration: number
  timestamp: number
  track_window: { current_track: { id: string | null; uri: string } }
} | null
type Lecteur = {
  connect(): Promise<boolean>
  disconnect(): void
  activateElement(): Promise<void>
  getCurrentState(): Promise<EtatSdk>
  addListener(evt: string, cb: (arg: any) => void): void
}
declare global {
  interface Window {
    onSpotifyWebPlaybackSDKReady?: () => void
    Spotify?: { Player: new (opts: any) => Lecteur }
  }
}

function chargerSdk(): Promise<void> {
  if (window.Spotify) return Promise.resolve()
  return new Promise((resolve) => {
    window.onSpotifyWebPlaybackSDKReady = () => resolve()
    if (!document.querySelector('script[data-spotify-sdk]')) {
      const s = document.createElement('script')
      s.src = 'https://sdk.scdn.co/spotify-player.js'
      s.dataset.spotifySdk = '1'
      document.body.appendChild(s)
      log('info', 'chargement du SDK spotify-player.js')
    }
  })
}

// Mesures de la dernière lecture
type Mesure = {
  morceau: number
  positionDemandee: number
  tOrdre: number // performance.now() à l'envoi
  msReponseApi?: number // durée de l'appel PUT /play
  msConfirmation?: number // ordre -> premier état "lecture" du SDK
  positionSdk?: number // position donnée par le SDK à la confirmation
  ecartSdk?: number // position réelle - position attendue (SDK, ~2 s après confirmation)
  ecartApi?: number // idem via GET /me/player
}

function Ordinateur() {
  const [deviceId, setDeviceId] = useState<string | null>(null)
  const [statut, setStatut] = useState('lecteur non chargé')
  const [index, setIndex] = useState(0)
  const [revele, setRevele] = useState(false)
  const [pauseAuto, setPauseAuto] = useState(true)
  const [mesure, setMesure] = useState<Mesure | null>(null)
  const [enLecture, setEnLecture] = useState(false)

  const lecteur = useRef<Lecteur | null>(null)
  const mesureRef = useRef<Mesure | null>(null)
  const minuteurPause = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const deviceRef = useRef<string | null>(null)
  const pauseAutoRef = useRef(pauseAuto)
  pauseAutoRef.current = pauseAuto

  const majMesure = (m: Partial<Mesure>) => {
    if (!mesureRef.current) return
    mesureRef.current = { ...mesureRef.current, ...m }
    setMesure(mesureRef.current)
  }

  // ---------- création du lecteur ----------
  useEffect(() => {
    surveillerJeton()
    if (!lireJeton()) {
      setStatut('pas connecté : passe d’abord par /connexion')
      return
    }
    let annule = false
    chargerSdk().then(() => {
      if (annule || !window.Spotify) return
      log('info', 'SDK prêt, création du lecteur')
      const p = new window.Spotify.Player({
        name: 'On Track (ordinateur)',
        volume: 0.8,
        getOAuthToken: (cb: (t: string) => void) => {
          log('auth', 'le SDK demande un jeton')
          getAccessToken()
            .then(cb)
            .catch((e) => log('erreur', `jeton pour le SDK : ${e.message}`))
        },
      })
      lecteur.current = p

      p.addListener('ready', ({ device_id }) => {
        log('api', `SDK ready, device_id ${device_id}`)
        deviceRef.current = device_id
        setDeviceId(device_id)
        setStatut('prêt')
      })
      p.addListener('not_ready', ({ device_id }) => {
        log('erreur', `SDK not_ready, device_id ${device_id}`)
        deviceRef.current = null
        setDeviceId(null)
        setStatut('hors ligne')
      })
      for (const evt of ['initialization_error', 'authentication_error', 'account_error', 'playback_error']) {
        p.addListener(evt, ({ message }) => {
          log('erreur', `SDK ${evt} : ${message}${evt === 'account_error' ? ' (compte non Premium ?)' : ''}`)
          setStatut(`${evt} : ${message}`)
        })
      }
      p.addListener('autoplay_failed', () => log('erreur', 'SDK autoplay_failed : le navigateur bloque le son'))
      p.addListener('player_state_changed', (etat: EtatSdk) => surEtat(etat))

      p.connect().then((ok) => log('info', `connect() → ${ok}`))
    })
    return () => {
      annule = true
      clearTimeout(minuteurPause.current)
      if (lecteur.current) {
        lecteur.current.disconnect()
        lecteur.current = null
        log('info', 'lecteur déconnecté')
      }
    }
  }, [])

  // ---------- état du SDK ----------
  function surEtat(etat: EtatSdk) {
    if (!etat) {
      log('api', 'SDK état : aucun (lecture transférée ailleurs ?)')
      setEnLecture(false)
      return
    }
    const id = etat.track_window.current_track.id
    // pas de titre dans le journal : seulement l'id, qui ne dit rien à l'œil
    log('api', `SDK état : ${etat.paused ? 'pause' : 'lecture'}, position ${etat.position} ms, morceau ${id}`)
    setEnLecture(!etat.paused)

    const m = mesureRef.current
    if (m && m.msConfirmation === undefined && !etat.paused && id === tracks[m.morceau].id) {
      const ms = Math.round(performance.now() - m.tOrdre)
      majMesure({ msConfirmation: ms, positionSdk: etat.position })
      log('info', `lecture confirmée ${ms} ms après l’ordre, position SDK ${etat.position} ms (demandé ${m.positionDemandee})`)
      verifierTitreExpose()
      programmerPause()
      setTimeout(() => mesurerEcart(), 2000)
    }
  }

  // Le navigateur peut afficher le titre (contrôles média, titre d'onglet) : on vérifie et on masque.
  function verifierTitreExpose() {
    const meta = navigator.mediaSession?.metadata
    log('info', `mediaSession : titre ${meta?.title ? 'présent (le navigateur peut l’afficher)' : 'absent'}, titre d’onglet « ${document.title} »`)
    if (meta?.title && 'MediaMetadata' in window) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: 'On Track', artist: '?' })
      log('info', 'mediaSession remplacée par « On Track »')
    }
  }

  function programmerPause() {
    clearTimeout(minuteurPause.current)
    if (!pauseAutoRef.current) return
    log('info', `pause programmée dans ${DUREE_PASSAGE_MS / 1000} s (après confirmation)`)
    minuteurPause.current = setTimeout(() => {
      log('info', 'fin du passage : pause automatique')
      pause()
    }, DUREE_PASSAGE_MS)
  }

  // Écart = position réelle - (position demandée + temps écoulé depuis la confirmation)
  async function mesurerEcart() {
    const m = mesureRef.current
    if (!m || m.msConfirmation === undefined) return
    const tConfirmation = m.tOrdre + m.msConfirmation
    const etat = await lecteur.current?.getCurrentState()
    if (etat && !etat.paused) {
      const attendu = m.positionDemandee + (performance.now() - tConfirmation)
      const ecart = Math.round(etat.position - attendu)
      majMesure({ ecartSdk: ecart })
      log('info', `écart SDK : position ${etat.position} ms, attendu ${Math.round(attendu)} ms → ${ecart} ms`)
    }
    const tDebut = performance.now()
    const r = await spotifyFetch('/me/player')
    if (r.ok && r.data?.progress_ms != null) {
      // on suppose que Spotify a lu la position au milieu de l'aller-retour
      const attendu = m.positionDemandee + (tDebut + r.ms / 2 - tConfirmation)
      const ecart = Math.round(r.data.progress_ms - attendu)
      majMesure({ ecartApi: ecart })
      log('info', `écart API : progress_ms ${r.data.progress_ms}, attendu ~${Math.round(attendu)} ms → ${ecart} ms, appareil « ${r.data.device?.name} »`)
    }
  }

  // ---------- commandes ----------
  async function lire(i = index) {
    const id = deviceRef.current
    if (!id || !lecteur.current) return
    clearTimeout(minuteurPause.current)
    // obligatoire dans un clic, sinon le navigateur bloque le son (Safari, Chrome mobile)
    await lecteur.current.activateElement()
    const t = tracks[i]
    mesureRef.current = { morceau: i, positionDemandee: t.positionMs, tOrdre: performance.now() }
    setMesure(mesureRef.current)
    const r = await spotifyFetch(`/me/player/play?device_id=${id}`, {
      method: 'PUT',
      body: { uris: [uri(t)], position_ms: t.positionMs },
    })
    majMesure({ msReponseApi: r.ms })
    if (r.status === 403) log('erreur', 'lecture refusée (403) : compte non Premium ?', r.data)
  }

  async function pause() {
    clearTimeout(minuteurPause.current)
    const id = deviceRef.current
    if (!id) return
    await spotifyFetch(`/me/player/pause?device_id=${id}`, { method: 'PUT' })
  }

  const t = tracks[index]

  return (
    <main>
      <h1>Ordinateur : lecteur intégré</h1>
      <p>
        Lecteur : {statut}
        {deviceId && (
          <>
            {' '}
            (device_id <code>{deviceId}</code>)
          </>
        )}
      </p>
      {!lireJeton() && <Link to="/connexion">Se connecter</Link>}

      <h2>Morceau</h2>
      <p>
        {tracks.map((_, i) => (
          <label key={i} style={{ marginRight: 12 }}>
            <input
              type="radio"
              checked={i === index}
              onChange={() => {
                setIndex(i)
                setRevele(false)
              }}
            />{' '}
            Morceau {i + 1}
          </label>
        ))}
      </p>
      <p>Début du passage : {(t.positionMs / 1000).toFixed(0)} s</p>
      <p>
        Titre : {revele ? `${t.titre}, ${t.artiste} (${t.indice})` : '••••••••'}{' '}
        <button onClick={() => setRevele((v) => !v)}>{revele ? 'Masquer' : 'Révéler'}</button>
      </p>

      <h2>Commandes</h2>
      <p>
        <button disabled={!deviceId} onClick={() => lire().catch((e) => log('erreur', e.message))}>
          Lire
        </button>{' '}
        <button
          disabled={!deviceId || !mesure}
          onClick={() => lire(mesure?.morceau ?? index).catch((e) => log('erreur', e.message))}
        >
          Réécouter
        </button>{' '}
        <button disabled={!deviceId} onClick={() => pause().catch((e) => log('erreur', e.message))}>
          Pause
        </button>{' '}
        {enLecture ? '▶ en lecture' : '⏸ arrêté'}
      </p>
      <p>
        <label>
          <input type="checkbox" checked={pauseAuto} onChange={(e) => setPauseAuto(e.target.checked)} /> Pause
          automatique {DUREE_PASSAGE_MS / 1000} s après la confirmation de lecture
        </label>
      </p>

      <h2>Mesures de la dernière lecture</h2>
      {mesure ? (
        <ul>
          <li>Morceau {mesure.morceau + 1}, position demandée {mesure.positionDemandee} ms</li>
          <li>Réponse de l’API (PUT /play) : {fmt(mesure.msReponseApi)}</li>
          <li>Ordre → lecture confirmée par le SDK : {fmt(mesure.msConfirmation)} (cible &lt; 1500 ms)</li>
          <li>Position SDK à la confirmation : {fmt(mesure.positionSdk)}</li>
          <li>Écart de position, SDK (~2 s après) : {fmt(mesure.ecartSdk)} (cible &lt; 1000 ms)</li>
          <li>Écart de position, GET /me/player : {fmt(mesure.ecartApi)}</li>
        </ul>
      ) : (
        <p>Aucune lecture.</p>
      )}

      <Journal />
    </main>
  )
}

const fmt = (ms?: number) => (ms === undefined ? '…' : `${ms} ms`)
