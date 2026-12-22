// Adresse de retour Spotify : échange le code contre un jeton, puis renvoie vers /connexion.
import { useEffect, useState } from 'react'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { Journal, log } from '../lib/journal'
import { traiterRetour } from '../lib/spotify'

export const Route = createFileRoute('/callback')({
  ssr: false,
  component: Callback,
})

let dejaTraite = false // le code ne s'échange qu'une fois

function Callback() {
  const navigate = useNavigate()
  const [erreur, setErreur] = useState<string | null>(null)

  useEffect(() => {
    if (dejaTraite) return
    dejaTraite = true
    traiterRetour(new URLSearchParams(location.search))
      .then(() => navigate({ to: '/connexion', replace: true }))
      .catch((e: Error) => {
        log('erreur', `connexion échouée : ${e.message}`)
        setErreur(e.message)
      })
  }, [navigate])

  return (
    <main>
      <h1>Retour de Spotify</h1>
      {erreur ? (
        <p>
          Erreur : {erreur}. <Link to="/connexion">Revenir à /connexion</Link>
        </p>
      ) : (
        <p>Échange du code contre un jeton…</p>
      )}
      <Journal />
    </main>
  )
}
