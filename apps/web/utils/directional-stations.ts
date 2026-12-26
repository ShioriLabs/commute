/** Read the direction from TJ haltes split in two: "Kali Grogol Arah Utara". The API joins them. */

const ARAH_SUFFIX = /\s+Arah\s+(Utara|Selatan|Timur|Barat)$/i

/** "Kali Grogol Arah Utara" to "Kali Grogol". */
export function directionalBaseName(name: string): string {
  return name.replace(ARAH_SUFFIX, '')
}

/** "Kali Grogol Arah Utara" to "Utara", else null. */
export function directionOf(name: string): string | null {
  return name.match(ARAH_SUFFIX)?.[1] ?? null
}
