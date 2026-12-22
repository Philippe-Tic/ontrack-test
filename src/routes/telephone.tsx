// /telephone : on choisit un morceau, on touche « Prêt », on pose le téléphone face contre la table :
// la lecture part sur l'app Spotify du téléphone. Pause 30 s après confirmation. Relever = révéler le titre.
import { useEffect, useRef, useState } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import { Journal, log } from '../lib/journal'
import { lireJeton, spotifyFetch, surveillerJeton } from '../lib/spotify'
import { tracks, uri } from '../tracks'

export const Route = createFileRoute('/telephone')({
  ssr: false,
  component: Telephone,
})

const DUREE_PASSAGE_MS = 30_000
const CLE_APPAREIL = 'ontrack.appareil_telephone'

// écouteur unique, qui délègue au gestionnaire du composant monté (retirable proprement)
let gestionnaireCourant: ((e: DeviceOrientationEvent) => void) | null = null
const ecouteurStable = (e: DeviceOrientationEvent) => gestionnaireCourant?.(e)

type Appareil = { id: string | null; name: string; type: string; is_active: boolean }

// attente : pas armé · arme : attend le téléphone relevé avant d'accepter un retournement (évite les faux départs)
// pret : attend le retournement · lancement : ordre envoyé · lecture : confirmée · fini : en pause
type Phase = 'attente' | 'arme' | 'pret' | 'lancement' | 'lecture' | 'fini'

type Mesure = {
  morceau: number
  positionDemandee: number
  tOrdre: number // performance.now()
  dateOrdre: number // Date.now(), pour comparer au timestamp de Spotify
  msReponseApi?: number
  msConfirmation?: number // ordre -> premier GET /me/player qui montre la lecture
  ecartPolling?: number
  msRecalage?: number // durée du PUT /seek quand la position demandée a été ignorée
  ecartApresRecalage?: number
  ecartTimestamp?: number
  retardPause?: number // retard du minuteur de pause (page endormie ?)
}

function Telephone() {
  const [appareils, setAppareils] = useState<Appareil[]>([])
  const [appareilId, setAppareilId] = useState<string>(() => localStorage.getItem(CLE_APPAREIL) ?? '')
  const [index, setIndex] = useState(0)
  const [phase, setPhaseEtat] = useState<Phase>('attente')
  const [revele, setRevele] = useState(false)
  const [beta, setBeta] = useState<number | null>(null)
  const [gamma, setGamma] = useState<number | null>(null)
  const [seuilFace, setSeuilFace] = useState(150)
  const [seuilReleve, setSeuilReleve] = useState(60)
  const [maintienMs, setMaintienMs] = useState(400)
  const [compte, setCompte] = useState<number | null>(null)
  const [wakeLockActif, setWakeLockActif] = useState(false)
  const [mesure, setMesure] = useState<Mesure | null>(null)

  // refs lues par les gestionnaires d'événements
  const phaseRef = useRef<Phase>('attente')
  const indexRef = useRef(0)
  const appareilRef = useRef('')
  const seuils = useRef({ face: 150, releve: 60, maintien: 400 })
  const debutFace = useRef<number | null>(null)
  const mesureRef = useRef<Mesure | null>(null)
  const wakeLock = useRef<any>(null)
  const wakeLockVoulu = useRef(false)
  const capteurActif = useRef(false)
  const minuteurPause = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const dernierLogCapteur = useRef(0)
  // surveillance de la liste des appareils : depuis quand chaque smartphone est visible
  const [surveillance, setSurveillance] = useState(true)
  // décoché par défaut : sur iPhone, progress_ms semble faux juste après le lancement (le son est pourtant au bon passage)
  const [recalage, setRecalage] = useState(false)
  const recalageRef = useRef(false)
  recalageRef.current = recalage
  const [presence, setPresence] = useState<string>('…')
  const smartphonesVus = useRef(new Map<string, { nom: string; depuis: number }>())
  const derniereInterrogation = useRef<number | null>(null)
  const aEteRetourne = useRef(false) // le téléphone a été posé face contre la table pendant cette manche
  const gestionnaire = useRef<(e: DeviceOrientationEvent) => void>(() => {})

  indexRef.current = index
  appareilRef.current = appareilId
  seuils.current = { face: seuilFace, releve: seuilReleve, maintien: maintienMs }

  const setPhase = (p: Phase) => {
    if (phaseRef.current !== p) log('info', `phase : ${phaseRef.current} → ${p}`)
    phaseRef.current = p
    setPhaseEtat(p)
  }
  const majMesure = (m: Partial<Mesure>) => {
    if (!mesureRef.current) return
    mesureRef.current = { ...mesureRef.current, ...m }
    setMesure(mesureRef.current)
  }

  // ---------- appareils ----------
  // Toutes les 5 s : note dans le journal l'apparition et la disparition des smartphones.
  // Quand Safari est en arrière-plan, la page est gelée : l'écart entre deux interrogations le montre.
  useEffect(() => {
    if (!surveillance || !lireJeton()) return
    log('info', 'surveillance des appareils : toutes les 5 s')
    let actif = true
    const tour = async () => {
      const r = await spotifyFetch<{ devices: Appareil[] }>('/me/player/devices', { journal: false }).catch(() => null)
      if (!actif || !r?.ok) return
      const maintenant = Date.now()
      const trou = derniereInterrogation.current ? maintenant - derniereInterrogation.current : 0
      if (trou > 15_000) log('visibilité', `surveillance interrompue ${Math.round(trou / 1000)} s (page gelée ?)`)
      derniereInterrogation.current = maintenant

      const liste = r.data?.devices ?? []
      setAppareils(liste)
      const vus = smartphonesVus.current
      const actuels = liste.filter((a) => a.type === 'Smartphone' && a.id)
      for (const a of actuels) {
        if (!vus.has(a.id!)) {
          vus.set(a.id!, { nom: a.name, depuis: maintenant })
          log('api', `smartphone APPARU : « ${a.name} »${a.is_active ? ' (actif)' : ''}, phase ${phaseRef.current}`)
          if (!appareilRef.current) choisirAppareil(a.id!)
        }
      }
      for (const [id, v] of vus) {
        if (!actuels.some((a) => a.id === id)) {
          vus.delete(id)
          log('erreur', `smartphone DISPARU : « ${v.nom} » après ${Math.round((maintenant - v.depuis) / 1000)} s de présence (±5 s), phase ${phaseRef.current}`)
        }
      }
      setPresence(
        actuels.length
          ? actuels.map((a) => `${a.name} (depuis ${Math.round((maintenant - vus.get(a.id!)!.depuis) / 1000)} s)`).join(', ')
          : 'aucun smartphone',
      )
    }
    tour()
    const t = setInterval(tour, 5000)
    return () => {
      actif = false
      clearInterval(t)
      log('info', 'surveillance des appareils arrêtée')
    }
  }, [surveillance])

  async function chargerAppareils() {
    const r = await spotifyFetch<{ devices: Appareil[] }>('/me/player/devices')
    if (!r.ok) return
    const liste = r.data?.devices ?? []
    setAppareils(liste)
    // choix par défaut : un smartphone seulement (jamais une TV ou une enceinte par surprise)
    if (!liste.some((a) => a.id === appareilRef.current)) {
      const choix = liste.find((a) => a.type === 'Smartphone')
      if (choix?.id) choisirAppareil(choix.id)
      else log('info', 'aucun smartphone dans la liste : ouvre Spotify sur le téléphone puis rafraîchis')
    }
  }
  function choisirAppareil(id: string) {
    setAppareilId(id)
    localStorage.setItem(CLE_APPAREIL, id)
    log('info', `appareil choisi : ${id}`)
  }

  useEffect(() => {
    surveillerJeton()
    if (lireJeton()) chargerAppareils().catch((e) => log('erreur', e.message))
    log('info', `capteur : DeviceOrientationEvent ${'DeviceOrientationEvent' in window ? 'présent' : 'absent'}, requestPermission ${typeof (window as any).DeviceOrientationEvent?.requestPermission === 'function' ? 'oui' : 'non'}, wakeLock ${'wakeLock' in navigator ? 'présent' : 'absent'}, contexte sécurisé ${window.isSecureContext}`)

    // le wake lock est relâché quand la page est cachée : on le redemande au retour
    const surVisibilite = () => {
      if (document.visibilityState === 'visible' && wakeLockVoulu.current) demanderWakeLock('retour de visibilité')
    }
    document.addEventListener('visibilitychange', surVisibilite)
    return () => {
      document.removeEventListener('visibilitychange', surVisibilite)
      window.removeEventListener('deviceorientation', ecouteurStable)
      clearTimeout(minuteurPause.current)
      wakeLock.current?.release?.()
    }
  }, [])

  // ---------- écran allumé ----------
  async function demanderWakeLock(raison: string) {
    if (!('wakeLock' in navigator)) {
      log('erreur', 'wakeLock non disponible sur ce navigateur')
      return
    }
    try {
      const wl = await (navigator as any).wakeLock.request('screen')
      wakeLock.current = wl
      setWakeLockActif(true)
      log('info', `wakeLock obtenu (${raison})`)
      wl.addEventListener('release', () => {
        setWakeLockActif(false)
        log('visibilité', 'wakeLock relâché')
      })
    } catch (e: any) {
      log('erreur', `wakeLock refusé (${raison}) : ${e.message}`)
    }
  }

  // ---------- capteur ----------
  gestionnaire.current = (e) => surOrientation(e)
  gestionnaireCourant = gestionnaire.current
  function surOrientation(e: DeviceOrientationEvent) {
    const b = e.beta
    setBeta(b)
    setGamma(e.gamma)
    if (b == null) return
    const abs = Math.abs(b)
    const maintenant = performance.now()

    // échantillon brut dans le journal, une fois par seconde
    if (maintenant - dernierLogCapteur.current > 1000) {
      dernierLogCapteur.current = maintenant
      log('capteur', `beta ${b.toFixed(1)} gamma ${e.gamma?.toFixed(1)} |beta| ${abs.toFixed(1)}`)
    }

    const p = phaseRef.current
    const s = seuils.current

    if (p === 'arme' && abs < s.releve) {
      log('capteur', `téléphone relevé (|beta| ${abs.toFixed(1)} < ${s.releve}) : prêt à être retourné`)
      setPhase('pret')
    }

    if (p === 'pret') {
      if (abs > s.face) {
        if (debutFace.current === null) {
          debutFace.current = maintenant
          log('capteur', `face contre la table ? |beta| ${abs.toFixed(1)} > ${s.face}, on attend ${s.maintien} ms`)
        } else if (maintenant - debutFace.current >= s.maintien) {
          log('capteur', `retournement confirmé après ${Math.round(maintenant - debutFace.current)} ms`)
          debutFace.current = null
          aEteRetourne.current = true
          lancer('retournement')
        }
      } else if (debutFace.current !== null) {
        log('capteur', `retournement annulé après ${Math.round(maintenant - debutFace.current)} ms (|beta| ${abs.toFixed(1)})`)
        debutFace.current = null
      }
    }

    if ((p === 'lancement' || p === 'lecture' || p === 'fini') && abs > s.face && !aEteRetourne.current) {
      aEteRetourne.current = true
      log('capteur', `téléphone face contre la table pendant la manche (|beta| ${abs.toFixed(1)})`)
    }
    if ((p === 'lancement' || p === 'lecture' || p === 'fini') && aEteRetourne.current && abs < s.releve) {
      setRevele((dejaRevele) => {
        if (!dejaRevele) log('capteur', `téléphone relevé (|beta| ${abs.toFixed(1)}) : titre révélé`)
        return true
      })
    }
  }

  async function activerCapteur() {
    if (capteurActif.current) return true
    const DOE = (window as any).DeviceOrientationEvent
    if (typeof DOE?.requestPermission === 'function') {
      try {
        const r = await DOE.requestPermission()
        log('capteur', `requestPermission → ${r}`)
        if (r !== 'granted') return false
      } catch (e: any) {
        log('erreur', `requestPermission : ${e.message}`)
        return false
      }
    }
    window.addEventListener('deviceorientation', ecouteurStable)
    capteurActif.current = true
    log('capteur', 'écoute de deviceorientation')
    return true
  }

  // ---------- geste « Prêt » ----------
  async function pret() {
    // les deux demandes doivent partir dans le geste : capteur d'abord (iOS est strict), puis écran
    wakeLockVoulu.current = true
    const [capteurOk] = await Promise.all([activerCapteur(), demanderWakeLock('Prêt')])
    if (!appareilRef.current) {
      log('erreur', 'aucun appareil choisi : ouvre Spotify et rafraîchis la liste')
      return
    }
    reinitialiserManche()
    if (capteurOk) setPhase('arme')
    else log('erreur', 'capteur indisponible : utilise « Lancer sans retourner »')
  }

  function reinitialiserManche() {
    clearTimeout(minuteurPause.current)
    debutFace.current = null
    aEteRetourne.current = false
    setRevele(false)
    setCompte(null)
    mesureRef.current = null
    setMesure(null)
  }

  async function sansRetourner() {
    wakeLockVoulu.current = true
    // capteur : pour révéler le titre quand on relève le téléphone après l'avoir posé
    await Promise.all([activerCapteur(), wakeLock.current && !wakeLock.current.released ? null : demanderWakeLock('Lancer sans retourner')])
    if (!appareilRef.current) {
      log('erreur', 'aucun appareil choisi')
      return
    }
    reinitialiserManche()
    setPhase('lancement')
    log('info', 'compte à rebours 3 s')
    for (let n = 3; n > 0; n--) {
      setCompte(n)
      await new Promise((r) => setTimeout(r, 1000))
    }
    setCompte(null)
    lancer('compte à rebours')
  }

  // ---------- lecture ----------
  async function lancer(origine: string) {
    const id = appareilRef.current
    const i = indexRef.current
    const t = tracks[i]
    setPhase('lancement')
    mesureRef.current = { morceau: i, positionDemandee: t.positionMs, tOrdre: performance.now(), dateOrdre: Date.now() }
    setMesure(mesureRef.current)
    log('ordre', `lancement (${origine}) du morceau ${i + 1}`)
    try {
      const r = await spotifyFetch(`/me/player/play?device_id=${id}`, {
        method: 'PUT',
        body: { uris: [uri(t)], position_ms: t.positionMs },
      })
      majMesure({ msReponseApi: r.ms })
      if (!r.ok) {
        if (r.status === 404) log('erreur', 'appareil introuvable (404) : ouvre Spotify sur le téléphone puis rafraîchis la liste')
        if (r.status === 403) log('erreur', 'lecture refusée (403) : compte non Premium ?')
        setPhase('fini')
        return
      }
      attendreConfirmation()
    } catch (e: any) {
      log('erreur', e.message)
      setPhase('fini')
    }
  }

  // Pas de SDK sur téléphone : on interroge GET /me/player jusqu'à voir le bon morceau en lecture.
  async function attendreConfirmation() {
    const m = mesureRef.current
    if (!m) return
    const t = tracks[m.morceau]
    for (let essai = 0; essai < 40; essai++) {
      const tDebut = performance.now()
      const r = await spotifyFetch('/me/player')
      if (mesureRef.current !== m) return // manche abandonnée
      const d = r.data
      if (r.ok && d?.is_playing && d.item?.id === t.id) {
        const tMilieu = tDebut + r.ms / 2
        const ms = Math.round(tMilieu - m.tOrdre)
        // estimation par le timestamp Spotify (heure du dernier changement d'état) : dépend du décalage d'horloge
        const dateMilieu = Date.now() - r.ms / 2
        const ecartTs = Math.round(d.progress_ms - (dateMilieu - d.timestamp) - m.positionDemandee)
        majMesure({ msConfirmation: ms, ecartTimestamp: ecartTs })
        log('info', `lecture confirmée ~${ms} ms après l’ordre (essai ${essai + 1}), progress_ms ${d.progress_ms}, timestamp Spotify ${d.timestamp} (ordre à ${m.dateOrdre}), appareil « ${d.device?.name} »`)
        setPhase('lecture')
        setTimeout(() => mesurerEcart(tMilieu, d.progress_ms), 2000)

        // L'iPhone tout juste réveillé ignore parfois position_ms et part du début : on recale.
        const positionFausse = Math.abs(d.progress_ms - m.positionDemandee) > 2000
        if (positionFausse && !recalageRef.current) {
          log('erreur', `position annoncée ${d.progress_ms} ms au lieu de ${m.positionDemandee} : à vérifier à l'oreille (recalage désactivé)`)
        }
        if (positionFausse && recalageRef.current) {
          log('erreur', `position annoncée ${d.progress_ms} ms au lieu de ${m.positionDemandee} : recalage`)
          const r2 = await spotifyFetch(`/me/player/seek?position_ms=${m.positionDemandee}&device_id=${appareilRef.current}`, {
            method: 'PUT',
          })
          const tRecale = performance.now()
          majMesure({ msRecalage: r2.ms })
          // le passage de 30 s commence au recalage
          programmerPause(tRecale)
          setTimeout(() => mesurerApresRecalage(tRecale), 2000)
        } else {
          programmerPause(performance.now())
        }
        return
      }
      await new Promise((res) => setTimeout(res, 250))
    }
    log('erreur', 'lecture non confirmée après 40 essais')
  }

  async function mesurerEcart(tConfirmation: number, progressConfirmation: number) {
    const m = mesureRef.current
    if (!m) return
    const tDebut = performance.now()
    const r = await spotifyFetch('/me/player')
    if (!r.ok || r.data?.progress_ms == null) return
    // la position doit avoir avancé d'autant que le temps écoulé ; l'écart de départ se lit à la confirmation
    const ecoule = tDebut + r.ms / 2 - tConfirmation
    const derive = Math.round(r.data.progress_ms - progressConfirmation - ecoule)
    const ecart = Math.round(progressConfirmation - m.positionDemandee - (m.msConfirmation ?? 0) + (m.msReponseApi ?? 0))
    majMesure({ ecartPolling: ecart })
    log('info', `écart (polling) : position à la confirmation ${progressConfirmation} ms, demandé ${m.positionDemandee} ms, ≈ ${ecart} ms ; dérive sur ${Math.round(ecoule)} ms : ${derive} ms`)
  }

  // Écart après recalage : position lue - (position demandée + temps écoulé depuis la réponse du /seek)
  async function mesurerApresRecalage(tRecale: number) {
    const m = mesureRef.current
    if (!m) return
    const tDebut = performance.now()
    const r = await spotifyFetch('/me/player')
    if (!r.ok || r.data?.progress_ms == null) return
    const attendu = m.positionDemandee + (tDebut + r.ms / 2 - tRecale)
    const ecart = Math.round(r.data.progress_ms - attendu)
    majMesure({ ecartApresRecalage: ecart })
    log('info', `écart après recalage : progress_ms ${r.data.progress_ms}, attendu ~${Math.round(attendu)} ms → ${ecart} ms`)
  }

  function programmerPause(tConfirmation: number) {
    clearTimeout(minuteurPause.current)
    log('info', `pause programmée dans ${DUREE_PASSAGE_MS / 1000} s (après confirmation)`)
    minuteurPause.current = setTimeout(() => {
      const retard = Math.round(performance.now() - tConfirmation - DUREE_PASSAGE_MS)
      majMesure({ retardPause: retard })
      log('info', `fin du passage : pause automatique (minuteur en retard de ${retard} ms, visibilité ${document.visibilityState})`)
      pause()
    }, DUREE_PASSAGE_MS)
  }

  async function pause() {
    clearTimeout(minuteurPause.current)
    if (!appareilRef.current) return
    await spotifyFetch(`/me/player/pause?device_id=${appareilRef.current}`, { method: 'PUT' }).catch((e) =>
      log('erreur', e.message),
    )
    setPhase('fini')
  }

  // ---------- affichage ----------
  const t = tracks[index]
  const gros = { fontSize: 20, padding: '12px 18px', margin: 4 }

  if (!lireJeton()) {
    return (
      <main>
        <h1>Téléphone</h1>
        <p>
          Pas connecté : <Link to="/connexion">passe d’abord par /connexion</Link>.
        </p>
        <Journal />
      </main>
    )
  }

  return (
    <main>
      <h1>Téléphone</h1>

      <h2>Appareil</h2>
      <p>
        <select value={appareilId} onChange={(e) => choisirAppareil(e.target.value)}>
          <option value="">(aucun)</option>
          {appareils.map((a) => (
            <option key={a.id ?? a.name} value={a.id ?? ''}>
              {a.name} ({a.type}){a.is_active ? ' · actif' : ''}
            </option>
          ))}
        </select>{' '}
        <button onClick={() => chargerAppareils().catch((e) => log('erreur', e.message))}>Rafraîchir</button>{' '}
        <a href="spotify:" onClick={() => log('ordre', 'ouverture de l’app Spotify (lien spotify:)')}>
          Ouvrir Spotify
        </a>
      </p>

      <p>
        <label>
          <input type="checkbox" checked={surveillance} onChange={(e) => setSurveillance(e.target.checked)} /> Surveiller la
          liste toutes les 5 s
        </label>{' '}
        · Smartphone visible : <strong>{presence}</strong>
      </p>

      <p>
        <label>
          <input type="checkbox" checked={recalage} onChange={(e) => setRecalage(e.target.checked)} /> Recaler (PUT /seek)
          si la position annoncée par Spotify est à plus de 2 s de la position demandée
        </label>
      </p>

      <h2>Morceau</h2>
      <p>
        {tracks.map((_, i) => (
          <label key={i} style={{ marginRight: 12, display: 'inline-block' }}>
            <input
              type="radio"
              checked={i === index}
              disabled={phase === 'lancement' || phase === 'lecture'}
              onChange={() => {
                setIndex(i)
                reinitialiserManche()
                setPhase('attente')
              }}
            />{' '}
            {i + 1}
          </label>
        ))}
      </p>

      <p>
        <button style={gros} onClick={() => pret().catch((e) => log('erreur', e.message))}>
          Prêt
        </button>
        <button
          style={gros}
          disabled={phase === 'lancement' || phase === 'lecture'}
          onClick={() => sansRetourner().catch((e) => log('erreur', e.message))}
        >
          Lancer sans retourner
        </button>
        <button style={gros} onClick={() => pause()}>
          Pause
        </button>
      </p>

      <p style={{ fontSize: 22 }}>
        <strong>{libellePhase(phase)}</strong>
        {compte !== null && <> · {compte}</>}
      </p>

      <p style={{ fontSize: 22 }}>
        Titre : {revele ? `${t.titre}, ${t.artiste} (${t.indice})` : '••••••••'}{' '}
        {!revele && <button onClick={() => setRevele(true)}>Révéler</button>}
      </p>

      <h2>Capteur</h2>
      <p style={{ fontFamily: 'monospace', fontSize: 18 }}>
        beta {beta?.toFixed(1) ?? '—'} · gamma {gamma?.toFixed(1) ?? '—'} · |beta| {beta != null ? Math.abs(beta).toFixed(1) : '—'}
      </p>
      <p>
        Écran allumé (wakeLock) : {wakeLockActif ? 'oui' : 'non'}
      </p>
      <p>
        Face contre la table si |beta| &gt;{' '}
        <input type="number" value={seuilFace} onChange={(e) => setSeuilFace(+e.target.value)} style={{ width: 60 }} /> pendant{' '}
        <input type="number" value={maintienMs} onChange={(e) => setMaintienMs(+e.target.value)} style={{ width: 60 }} /> ms ·
        relevé si |beta| &lt;{' '}
        <input type="number" value={seuilReleve} onChange={(e) => setSeuilReleve(+e.target.value)} style={{ width: 60 }} />
      </p>

      <h2>Mesures de la dernière manche</h2>
      {mesure ? (
        <ul>
          <li>Morceau {mesure.morceau + 1}, position demandée {mesure.positionDemandee} ms</li>
          <li>Réponse de l’API (PUT /play) : {fmt(mesure.msReponseApi)}</li>
          <li>Ordre → lecture vue par GET /me/player : {fmt(mesure.msConfirmation)} (cible &lt; 1500 ms, précision ~250 ms)</li>
          <li>Écart de position (polling) : {fmt(mesure.ecartPolling)} (cible &lt; 1000 ms)</li>
          <li>Recalage : {mesure.msRecalage === undefined ? 'aucun' : `${mesure.msRecalage} ms, écart ensuite ${fmt(mesure.ecartApresRecalage)}`}</li>
          <li>Écart de position (timestamp Spotify, sensible à l’horloge) : {fmt(mesure.ecartTimestamp)}</li>
          <li>Retard du minuteur de pause : {fmt(mesure.retardPause)}</li>
        </ul>
      ) : (
        <p>Aucune manche.</p>
      )}

      <Journal />
    </main>
  )
}

function libellePhase(p: Phase) {
  return {
    attente: 'Choisis un morceau puis touche « Prêt »',
    arme: 'Tiens le téléphone écran vers toi…',
    pret: 'Pose le téléphone face contre la table',
    lancement: 'Lancement…',
    lecture: 'Lecture en cours',
    fini: 'Terminé : relève le téléphone pour voir le titre',
  }[p]
}

const fmt = (ms?: number) => (ms === undefined ? '…' : `${ms} ms`)
