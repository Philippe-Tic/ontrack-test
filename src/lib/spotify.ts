// Connexion Spotify : Authorization Code + PKCE, entièrement dans le navigateur.
// Aucun Client Secret : seul le Client ID public est utilisé.
import { log } from './journal'

export const CLIENT_ID = import.meta.env.VITE_SPOTIFY_CLIENT_ID as string | undefined
export const REDIRECT_URI = import.meta.env.VITE_SPOTIFY_REDIRECT_URI as string | undefined

const SCOPES = [
  'user-read-playback-state',
  'user-modify-playback-state',
  'streaming',
  'user-read-email',
  'user-read-private',
]

const CLE_JETON = 'ontrack.token'
const CLE_VERIFIER = 'ontrack.pkce_verifier'
const CLE_STATE = 'ontrack.pkce_state'
const MARGE_MS = 5 * 60 * 1000 // on rafraîchit 5 min avant l'expiration

export type Jeton = { access_token: string; refresh_token: string; expires_at: number; scope?: string }

// ---------- stockage ----------

export function lireJeton(): Jeton | null {
  try {
    return JSON.parse(localStorage.getItem(CLE_JETON) ?? 'null')
  } catch {
    return null
  }
}

function ecrireJeton(j: Jeton) {
  localStorage.setItem(CLE_JETON, JSON.stringify(j))
  ecouteursJeton.forEach((f) => f())
  programmerRafraichissement()
}

export function deconnecter() {
  localStorage.removeItem(CLE_JETON)
  if (minuteur) clearTimeout(minuteur)
  log('auth', 'déconnexion : jeton supprimé')
  ecouteursJeton.forEach((f) => f())
}

const ecouteursJeton = new Set<() => void>()
export function surChangementJeton(f: () => void) {
  ecouteursJeton.add(f)
  return () => {
    ecouteursJeton.delete(f)
  }
}

// ---------- PKCE ----------

function aleatoire(longueur: number) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  const octets = crypto.getRandomValues(new Uint8Array(longueur))
  return Array.from(octets, (o) => alphabet[o % alphabet.length]).join('')
}

async function challenge(verifier: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return btoa(String.fromCharCode(...new Uint8Array(hash)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

export async function seConnecter() {
  if (!CLIENT_ID || !REDIRECT_URI) {
    log('erreur', 'VITE_SPOTIFY_CLIENT_ID ou VITE_SPOTIFY_REDIRECT_URI manquant dans .env')
    return
  }
  if (!crypto.subtle) {
    log('erreur', 'crypto.subtle indisponible : la page doit être en HTTPS ou sur 127.0.0.1')
    return
  }
  const verifier = aleatoire(64)
  const state = aleatoire(16)
  localStorage.setItem(CLE_VERIFIER, verifier)
  localStorage.setItem(CLE_STATE, state)

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    scope: SCOPES.join(' '),
    code_challenge_method: 'S256',
    code_challenge: await challenge(verifier),
    state,
  })
  log('auth', `redirection vers Spotify depuis ${location.origin} (retour : ${REDIRECT_URI})`)
  location.assign(`https://accounts.spotify.com/authorize?${params}`)
}

async function appelToken(corps: Record<string, string>) {
  const debut = performance.now()
  const rep = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(corps),
  })
  const json = await rep.json().catch(() => ({}))
  const duree = Math.round(performance.now() - debut)
  if (!rep.ok) {
    log('erreur', `/api/token ${corps.grant_type} → ${rep.status} (${duree} ms)`, json)
    throw new Error(json.error_description ?? json.error ?? `HTTP ${rep.status}`)
  }
  log('auth', `/api/token ${corps.grant_type} → ${rep.status} (${duree} ms), expire dans ${json.expires_in} s, nouveau refresh_token : ${json.refresh_token ? 'oui' : 'non'}`)
  return json as { access_token: string; refresh_token?: string; expires_in: number; scope?: string }
}

// Appelé par /callback : échange le code contre un jeton.
export async function traiterRetour(params: URLSearchParams) {
  const erreur = params.get('error')
  if (erreur) throw new Error(`Spotify a refusé : ${erreur}`)
  const code = params.get('code')
  const state = params.get('state')
  const verifier = localStorage.getItem(CLE_VERIFIER)
  if (!code) throw new Error('pas de code dans l’adresse de retour')
  if (!verifier)
    throw new Error(
      `code_verifier introuvable sur ${location.origin} : la connexion a dû être lancée depuis une autre adresse ou un autre navigateur`,
    )
  if (state !== localStorage.getItem(CLE_STATE)) throw new Error('state différent : retour ignoré')

  log('auth', 'code reçu, échange contre un jeton')
  const r = await appelToken({
    grant_type: 'authorization_code',
    code,
    redirect_uri: REDIRECT_URI!,
    client_id: CLIENT_ID!,
    code_verifier: verifier,
  })
  localStorage.removeItem(CLE_VERIFIER)
  localStorage.removeItem(CLE_STATE)
  ecrireJeton({
    access_token: r.access_token,
    refresh_token: r.refresh_token!,
    expires_at: Date.now() + r.expires_in * 1000,
    scope: r.scope,
  })
}

// ---------- rafraîchissement ----------

let enCours: Promise<Jeton> | null = null

export function rafraichirJeton(raison = 'manuel'): Promise<Jeton> {
  // une seule requête à la fois : les appels simultanés partagent la même promesse
  if (enCours) return enCours
  const actuel = lireJeton()
  if (!actuel) return Promise.reject(new Error('pas connecté'))
  log('auth', `rafraîchissement du jeton (${raison})`)
  enCours = appelToken({
    grant_type: 'refresh_token',
    refresh_token: actuel.refresh_token,
    client_id: CLIENT_ID!,
  })
    .then((r) => {
      const j: Jeton = {
        access_token: r.access_token,
        // Spotify peut faire tourner le refresh_token : on garde le nouveau s'il y en a un
        refresh_token: r.refresh_token ?? actuel.refresh_token,
        expires_at: Date.now() + r.expires_in * 1000,
        scope: r.scope ?? actuel.scope,
      }
      ecrireJeton(j)
      return j
    })
    .finally(() => {
      enCours = null
    })
  return enCours
}

export async function getAccessToken(): Promise<string> {
  const j = lireJeton()
  if (!j) throw new Error('pas connecté')
  if (j.expires_at - MARGE_MS < Date.now()) return (await rafraichirJeton('expiration proche')).access_token
  return j.access_token
}

let minuteur: ReturnType<typeof setTimeout> | undefined

function programmerRafraichissement() {
  if (typeof window === 'undefined') return
  if (minuteur) clearTimeout(minuteur)
  const j = lireJeton()
  if (!j) return
  const delai = Math.max(0, j.expires_at - MARGE_MS - Date.now())
  minuteur = setTimeout(() => {
    rafraichirJeton('minuteur').catch(() => {})
  }, delai)
}

// À appeler une fois par page : minuteur + vérification au retour de visibilité
// (les minuteurs sont gelés quand le téléphone dort ou l'onglet est en arrière-plan).
let surveillanceActive = false
export function surveillerJeton() {
  if (surveillanceActive || typeof window === 'undefined') return
  surveillanceActive = true
  programmerRafraichissement()
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !lireJeton()) return
    getAccessToken()
      .then(programmerRafraichissement)
      .catch(() => {})
  })
}

// ---------- appels API ----------

// Le journal est visible à l'écran : on n'y met jamais le titre, l'album ou l'artiste du morceau.
function masquerTitre(data: any) {
  if (!data || typeof data !== 'object' || !data.item) return data
  return { ...data, item: { id: data.item.id, type: data.item.type, '(titre masqué)': true } }
}

export type Reponse<T = any> = { status: number; ok: boolean; data: T | null; ms: number }

export async function spotifyFetch<T = any>(
  chemin: string,
  // journal: false pour les interrogations répétées (seules les erreurs sont notées)
  options: { method?: string; body?: unknown; journal?: boolean } = {},
  deuxiemeEssai = false,
): Promise<Reponse<T>> {
  const method = options.method ?? 'GET'
  const token = await getAccessToken()
  const journal = options.journal !== false
  if (journal) log('ordre', `${method} ${chemin}`, options.body)
  const debut = performance.now()
  const rep = await fetch(`https://api.spotify.com/v1${chemin}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  })
  const ms = Math.round(performance.now() - debut)
  const texte = await rep.text()
  let data: any = null
  try {
    data = texte ? JSON.parse(texte) : null
  } catch {
    data = texte
  }
  if (journal || !rep.ok)
    log(rep.ok ? 'api' : 'erreur', `${method} ${chemin} → ${rep.status} (${ms} ms)`, masquerTitre(data) ?? undefined)

  // filet de sécurité : jeton refusé -> on rafraîchit une fois et on rejoue
  if (rep.status === 401 && !deuxiemeEssai) {
    await rafraichirJeton('réponse 401')
    return spotifyFetch(chemin, options, true)
  }
  return { status: rep.status, ok: rep.ok, data, ms }
}
