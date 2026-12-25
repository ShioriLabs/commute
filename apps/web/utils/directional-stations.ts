/*
 * TransJakarta splits some haltes into two `stations` rows, one per direction of
 * travel: "Kali Grogol Arah Utara" / "Kali Grogol Arah Selatan". The API folds
 * the pairs; this only reads the names.
 */

const ARAH_SUFFIX = /\s+Arah\s+(Utara|Selatan|Timur|Barat)$/i

/** "Kali Grogol Arah Utara" -> "Kali Grogol"; other names pass through. */
export function directionalBaseName(name: string): string {
  return name.replace(ARAH_SUFFIX, '')
}

/** "Kali Grogol Arah Utara" -> "Utara"; null when not a directional row. */
export function directionOf(name: string): string | null {
  return name.match(ARAH_SUFFIX)?.[1] ?? null
}
