// Les 5 morceaux de test, repris de docs/morceaux-de-test.md.
// Pour en changer : remplacer l'id (fin du lien open.spotify.com/track/<id>) et la position.

export type Morceau = {
  id: string // ID Spotify du morceau
  positionMs: number // début du passage
  titre: string
  artiste: string
  indice: string // le lien avec le thème
}

const mmss = (s: string) => {
  const [m, sec] = s.split(':').map(Number)
  return (m * 60 + sec) * 1000
}

export const tracks: Morceau[] = [
  { id: '2JBe8gPWMI6Slf19YdsHNy', positionMs: mmss('0:45'), titre: 'Yellow Submarine', artiste: 'The Beatles', indice: 'jaune' },
  { id: '54X78diSLoUDI3joC2bjMz', positionMs: mmss('1:50'), titre: 'Purple Rain', artiste: 'Prince', indice: 'violet' },
  { id: '30FURVTCpbKyykjSEQzGkH', positionMs: mmss('0:50'), titre: 'Back To Black', artiste: 'Amy Winehouse', indice: 'noir' },
  { id: '3lAun9V0YdTlCSIEXPvfsY', positionMs: mmss('0:35'), titre: 'La Vie en rose', artiste: 'Édith Piaf', indice: 'rose' },
  { id: '7lMIJ4EFWRVoAIPDpeGyM3', positionMs: mmss('0:30'), titre: 'Blue (Da Ba Dee)', artiste: 'Eiffel 65', indice: 'bleu' },
]

export const uri = (m: Morceau) => `spotify:track:${m.id}`
