import { STATION_SPONSORS } from '@commute/constants'

/*
 * Middot rather than "/" for lists of station names and platform numbers.
 * A slash reads as "or" and collides with the way stations sign a shared
 * island platform ("1/2"), so a direction label joined with slashes looked
 * like one more platform code. The middot separates without asserting a
 * relationship, and it is narrower — which matters because these labels
 * truncate beside the platform badge.
 */
export const LABEL_SEPARATOR = ' · '

/** Joins station names for a direction label: ['A','B'] -> 'A · B'. */
export function joinLabels(labels: string[]): string {
  return labels.join(LABEL_SEPARATOR)
}

/**
 * Renders a curated platform code for display. Values are stored in the GTFS
 * bare form ("3/4"); stations sign these as a range on one island platform, so
 * the separator is tightened rather than spaced.
 */
export function formatPlatformCode(code: string): string {
  return code.replace(/\s*\/\s*/g, '·')
}

const SHORT_WORDS: Record<string, string> = { Pasar: 'Ps.', Kampung: 'Kp.', Tanjung: 'Tj.' }

// Signage-style short form for compact surfaces only: "Kampung Bandan" → "Kp. Bandan".
export function shortStationName(name: string): string {
  return name.replace(/\b(Pasar|Kampung|Tanjung)\s+/g, (_, word: string) => `${SHORT_WORDS[word]} `)
}

// "Depok, Bogor & Nambo"
export function joinNames(names: string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`
}

const SPONSORS_BY_NAME = new Map(Object.entries(STATION_SPONSORS).map(([full, sponsor]) => [full.toLowerCase(), sponsor]))

/**
 * "Dukuh Atas BNI" → { name: 'Dukuh Atas', sponsor: 'BNI' }. Split when sponsor length is beyond `maxSponsorLength`
 */
export function splitSponsor(fullName: string, maxSponsorLength: number = 8): { name: string, sponsor: string | null } {
  const sponsor = SPONSORS_BY_NAME.get(fullName.toLowerCase())
  if (!sponsor || sponsor.length <= maxSponsorLength || !fullName.toLowerCase().endsWith(` ${sponsor.toLowerCase()}`)) return { name: fullName, sponsor: null }
  return { name: fullName.slice(0, -sponsor.length - 1), sponsor }
}
