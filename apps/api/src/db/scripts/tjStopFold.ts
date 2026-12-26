/** Fold corridor 3H's directional haltes onto the ones the poster draws. */
export const TJ_STOP_FOLD: Record<string, string> = {
  H00277P: 'H00278P', // Harmoni Arah Utara -> Harmoni
  H00279P: 'H00280P', // Sawah Besar Arah Utara -> Sawah Besar
  H00282P: 'H00281P' // Mangga Besar Arah Selatan -> Mangga Besar
}

/** Line colours where the feed disagrees with the poster. */
export const TJ_COLOR_OVERRIDES: Record<string, string> = {
  '7': 'E2285A',
  '7F': 'E2285A'
}
