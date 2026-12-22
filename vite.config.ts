import { defineConfig } from 'vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import react from '@vitejs/plugin-react'

// Spotify refuse "localhost" comme adresse de retour : on sert sur 127.0.0.1:3000.
export default defineConfig({
  server: { host: '127.0.0.1', port: 3000, strictPort: true },
  // Mode SPA : tout se passe dans le navigateur, on produit des fichiers statiques (déploiement Vercel).
  plugins: [tanstackStart({ spa: { enabled: true } }), react()],
})
