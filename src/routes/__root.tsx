import type { ReactNode } from 'react'
import { HeadContent, Link, Outlet, Scripts, createRootRoute } from '@tanstack/react-router'

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'On Track : test Spotify' },
    ],
  }),
  component: () => (
    <Document>
      <nav>
        <Link to="/">Accueil</Link> · <Link to="/connexion">/connexion</Link> · <Link to="/ordinateur">/ordinateur</Link> · <Link to="/telephone">/telephone</Link>
      </nav>
      <Outlet />
    </Document>
  ),
})

function Document({ children }: { children: ReactNode }) {
  return (
    <html lang="fr">
      <head>
        {/* Spotify ne connaît que 127.0.0.1 : localhost a son propre stockage et perdrait le code_verifier */}
        <script
          dangerouslySetInnerHTML={{
            __html: "if(location.hostname==='localhost')location.replace(location.href.replace('//localhost','//127.0.0.1'))",
          }}
        />
        <HeadContent />
      </head>
      <body suppressHydrationWarning style={{ fontFamily: 'system-ui, sans-serif', margin: 12 }}>
        {children}
        <Scripts />
      </body>
    </html>
  )
}
