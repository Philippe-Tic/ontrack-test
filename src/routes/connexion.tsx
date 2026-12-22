// /connexion : connexion Spotify, utilisateur, jeton, appareils.
import { useCallback, useEffect, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { Journal, log } from '../lib/journal'
import {
  CLIENT_ID,
  REDIRECT_URI,
  deconnecter,
  lireJeton,
  rafraichirJeton,
  seConnecter,
  spotifyFetch,
  surChangementJeton,
  surveillerJeton,
} from '../lib/spotify'

export const Route = createFileRoute('/connexion')({
  ssr: false,
  component: Connexion,
})

type Appareil = {
  id: string | null
  name: string
  type: string
  is_active: boolean
  is_restricted: boolean
  is_private_session: boolean
  volume_percent: number | null
}

function Connexion() {
  const [jeton, setJeton] = useState(lireJeton)
  const [moi, setMoi] = useState<any>(null)
  const [appareils, setAppareils] = useState<Appareil[] | null>(null)
  const [jetonVisible, setJetonVisible] = useState(false)
  const [maintenant, setMaintenant] = useState(Date.now())

  useEffect(() => {
    surveillerJeton()
    const stop = surChangementJeton(() => setJeton(lireJeton()))
    const t = setInterval(() => setMaintenant(Date.now()), 1000)
    return () => {
      stop()
      clearInterval(t)
    }
  }, [])

  const chargerMoi = useCallback(async () => {
    const r = await spotifyFetch('/me')
    if (r.ok) setMoi(r.data)
  }, [])

  const chargerAppareils = useCallback(async () => {
    const r = await spotifyFetch<{ devices: Appareil[] }>('/me/player/devices')
    if (r.ok) setAppareils(r.data?.devices ?? [])
  }, [])

  const connecte = !!jeton
  useEffect(() => {
    if (!connecte) return
    chargerMoi().catch((e) => log('erreur', e.message))
    chargerAppareils().catch((e) => log('erreur', e.message))
  }, [connecte, chargerMoi, chargerAppareils])

  const origineOk = location.protocol === 'https:' || location.hostname === '127.0.0.1'

  return (
    <main>
      <h1>Connexion Spotify</h1>

      {!origineOk && (
        <p>
          <strong>Attention :</strong> page ouverte sur {location.origin}. Utilise http://127.0.0.1:3000 (ordinateur)
          ou une adresse HTTPS (téléphone), sinon la connexion se perd au retour.
        </p>
      )}
      {(!CLIENT_ID || !REDIRECT_URI) && (
        <p>
          <strong>Attention :</strong> VITE_SPOTIFY_CLIENT_ID ou VITE_SPOTIFY_REDIRECT_URI manquant dans .env
          (redémarrer le serveur après modification).
        </p>
      )}
      {REDIRECT_URI && <p>Adresse de retour configurée : {REDIRECT_URI}</p>}

      {!jeton ? (
        <p>
          <button onClick={() => seConnecter()}>Se connecter à Spotify</button>
        </p>
      ) : (
        <>
          <h2>Utilisateur</h2>
          {moi ? (
            <ul>
              <li>Nom : {moi.display_name ?? '—'}</li>
              <li>Email : {moi.email ?? '—'}</li>
              <li>Id : {moi.id}</li>
              <li>Pays : {moi.country ?? '—'}</li>
              <li>
                Abonnement : {moi.product ?? 'non fourni (mode développement) : Premium détecté seulement à la lecture'}
              </li>
            </ul>
          ) : (
            <p>…</p>
          )}
          <button onClick={() => chargerMoi().catch((e) => log('erreur', e.message))}>Recharger l’utilisateur</button>

          <h2>Jeton</h2>
          <p style={{ wordBreak: 'break-all' }}>
            {jetonVisible ? jeton.access_token : jeton.access_token.slice(0, 12) + '…'}{' '}
            <button onClick={() => setJetonVisible((v) => !v)}>{jetonVisible ? 'Masquer' : 'Afficher en entier'}</button>
          </p>
          <p>
            Expire le {new Date(jeton.expires_at).toLocaleString('fr-FR')} (dans{' '}
            {formatDuree(jeton.expires_at - maintenant)}). Rafraîchissement automatique 5 min avant.
          </p>
          <p>Scopes : {jeton.scope ?? '—'}</p>
          <button onClick={() => rafraichirJeton('manuel').catch((e) => log('erreur', e.message))}>
            Rafraîchir le jeton maintenant
          </button>

          <h2>Appareils</h2>
          <button onClick={() => chargerAppareils().catch((e) => log('erreur', e.message))}>Rafraîchir la liste</button>{' '}
          <a href="spotify:" onClick={() => log('ordre', 'ouverture de l’app Spotify (lien spotify:)')}>
            Ouvrir l’app Spotify
          </a>
          {appareils === null ? (
            <p>…</p>
          ) : appareils.length === 0 ? (
            <p>Aucun appareil. Ouvre l’app Spotify sur le téléphone ou l’ordinateur, puis rafraîchis la liste.</p>
          ) : (
            <table border={1} cellPadding={4} style={{ borderCollapse: 'collapse', marginTop: 8 }}>
              <thead>
                <tr>
                  <th>Nom</th>
                  <th>Type</th>
                  <th>Id</th>
                  <th>Actif</th>
                  <th>Restreint</th>
                  <th>Session privée</th>
                  <th>Volume</th>
                </tr>
              </thead>
              <tbody>
                {appareils.map((a, i) => (
                  <tr key={a.id ?? i}>
                    <td>{a.name}</td>
                    <td>{a.type}</td>
                    <td style={{ fontFamily: 'monospace', fontSize: 11 }}>{a.id ?? '—'}</td>
                    <td>{a.is_active ? 'oui' : 'non'}</td>
                    <td>{a.is_restricted ? 'oui' : 'non'}</td>
                    <td>{a.is_private_session ? 'oui' : 'non'}</td>
                    <td>{a.volume_percent ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <p>
            <button onClick={deconnecter}>Se déconnecter</button>
          </p>
        </>
      )}

      <Journal />
    </main>
  )
}

function formatDuree(ms: number) {
  if (ms <= 0) return 'expiré'
  const s = Math.floor(ms / 1000)
  return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`
}
