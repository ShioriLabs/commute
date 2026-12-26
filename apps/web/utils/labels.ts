import { STATION_SPONSORS } from '@commute/constants'

/** Never "/", which looks like a platform code. */
export const LABEL_SEPARATOR = ' · '

/** ['A','B'] to 'A · B'. */
export function joinLabels(labels: string[]): string {
  return labels.join(LABEL_SEPARATOR)
}

/** Stored as "3/4". Shown tight, as on signs. */
export function formatPlatformCode(code: string): string {
  return code.replace(/\s*\/\s*/g, '·')
}

const SHORT_WORDS: Record<string, string> = { Pasar: 'Ps.', Kampung: 'Kp.', Tanjung: 'Tj.' }

/** "Kampung Bandan" to "Kp. Bandan". Only where space is short. */
export function shortStationName(name: string): string {
  return name.replace(/\b(Pasar|Kampung|Tanjung)\s+/g, (_, word: string) => `${SHORT_WORDS[word]} `)
}

/** "Depok, Bogor & Nambo" */
export function joinNames(names: string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`
}

const SPONSORS_BY_NAME = new Map(Object.entries(STATION_SPONSORS).map(([full, sponsor]) => [full.toLowerCase(), sponsor]))

/**
 * "Dukuh Atas BNI" to { name: 'Dukuh Atas', sponsor: 'BNI' }. Only a sponsor longer than
 * `maxSponsorLength` is split off.
 */
export function splitSponsor(fullName: string, maxSponsorLength: number = 8): { name: string, sponsor: string | null } {
  const sponsor = SPONSORS_BY_NAME.get(fullName.toLowerCase())
  if (!sponsor || sponsor.length <= maxSponsorLength || !fullName.toLowerCase().endsWith(` ${sponsor.toLowerCase()}`)) return { name: fullName, sponsor: null }
  return { name: fullName.slice(0, -sponsor.length - 1), sponsor }
}
