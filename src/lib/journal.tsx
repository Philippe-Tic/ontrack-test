// Journal d'événements horodatés à la milliseconde.
// Gardé en sessionStorage pour survivre aux redirections (/callback -> /connexion).
import { useEffect, useState } from 'react'

export type TypeEvenement = 'ordre' | 'api' | 'auth' | 'capteur' | 'visibilité' | 'erreur' | 'info'

export type Entree = { heure: string; t: number; type: TypeEvenement; message: string }

const CLE = 'ontrack.journal'
const MAX = 500

let entrees: Entree[] = []
const abonnes = new Set<() => void>()

function charger() {
  try {
    entrees = JSON.parse(sessionStorage.getItem(CLE) ?? '[]')
  } catch {
    entrees = []
  }
}

function sauver() {
  try {
    sessionStorage.setItem(CLE, JSON.stringify(entrees))
  } catch {
    // stockage plein ou indisponible : tant pis, le journal reste en mémoire
  }
  abonnes.forEach((f) => f())
}

function heure(d = new Date()) {
  const p = (n: number, l = 2) => String(n).padStart(l, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`
}

function resume(data: unknown): string {
  if (data === undefined) return ''
  let s: string
  try {
    s = typeof data === 'string' ? data : JSON.stringify(data)
  } catch {
    s = String(data)
  }
  return s.length > 600 ? s.slice(0, 600) + '…' : s
}

export function log(type: TypeEvenement, message: string, data?: unknown) {
  if (typeof window === 'undefined') return
  const d = resume(data)
  entrees = [
    { heure: heure(), t: Math.round(performance.now()), type, message: d ? `${message} ${d}` : message },
    ...entrees,
  ].slice(0, MAX)
  sauver()
}

export function viderJournal() {
  entrees = []
  sauver()
}

let initialise = false
function initialiser() {
  if (initialise) return
  initialise = true
  charger()
  log('info', `page chargée : ${location.origin}${location.pathname}${location.search ? ' (avec paramètres)' : ''}`)
  document.addEventListener('visibilitychange', () => log('visibilité', document.visibilityState))
  window.addEventListener('pagehide', () => log('visibilité', 'pagehide'))
  window.addEventListener('pageshow', (e) => log('visibilité', `pageshow (cache: ${e.persisted})`))
}

export function Journal() {
  const [, setN] = useState(0)

  useEffect(() => {
    initialiser()
    const f = () => setN((n) => n + 1)
    abonnes.add(f)
    f()
    return () => {
      abonnes.delete(f)
    }
  }, [])

  const texte = entrees.map((e) => `${e.heure}  +${e.t}ms  [${e.type}]  ${e.message}`).join('\n')

  return (
    <section>
      <hr />
      <h2>Journal</h2>
      <button onClick={viderJournal}>Vider</button>{' '}
      <button onClick={() => navigator.clipboard?.writeText(texte)}>Copier</button>
      <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12 }}>{texte || '(vide)'}</pre>
    </section>
  )
}
