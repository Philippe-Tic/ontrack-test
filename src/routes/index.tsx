import { Link, createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/')({
  component: () => (
    <main>
      <h1>On Track : test technique Spotify</h1>
      <ul>
        <li>
          <Link to="/connexion">/connexion</Link> : connexion, jeton, appareils
        </li>
        <li>
          <Link to="/ordinateur">/ordinateur</Link> : lecteur intégré, Lire / Réécouter / Pause
        </li>
        <li>
          <Link to="/telephone">/telephone</Link> : retourner le téléphone pour lancer
        </li>
      </ul>
    </main>
  ),
})
