import { Line } from 'models/line'
import { APT_CGK_LINE, BOGOR_LINE, CIKARANG_LINE, LINES, RANGKASBITUNG_LINE, TANGERANG_LINE, TANJUNG_PRIOK_LINE } from './lines'

/** Station names the API writes without spaces. */
const WELL_KNOWN_STATION_NAMES: Record<string, string> = {
  'KLDB': 'Klender Baru',
  'GST': 'Gang Sentiong',
  'DRN': 'Duren Kalibata',
  'LNA': 'Lenteng Agung',
  'PSM': 'Pasar Minggu',
  'PSMB': 'Pasar Minggu Baru',
  'BST': 'Bandara Soekarno-Hatta',
  'KPB': 'Kampung Bandan',
  'PRP': 'Parung Panjang',
  'SUDB': 'BNI City',
  // Schedule names, which come without codes
  'BANDARASOEKARNOHATTA': 'Bandara Soekarno-Hatta',
  'KAMPUNGBANDAN': 'Kampung Bandan',
  'PARUNGPANJANG': 'Parung Panjang',
  'SUDIRMAN BARU': 'BNI City',
  'JAKARTAKOTA': 'Jakarta Kota',
  'TANAHABANG': 'Tanah Abang',
  'TANJUNGPRIUK': 'Tanjung Priok',
  'KAMPUNGBANDAN VIA MRI': 'Kampung Bandan',
  'KAMPUNGBANDAN VIA PSE': 'Kampung Bandan',
  'ANGKE VIA MRI': 'Angke',
  'CIKARANG VIA MRI': 'Cikarang'
}

/**
 * Our code to the feed's, for stations KCI renamed. Keep our codes in the database and map only
 * when fetching. Add new renames here; missed ones go stale silently.
 */
const FEED_STATION_CODES: Record<string, string> = {
  TTI: 'THI', // Tanah Tinggi
  GGL: 'GRG' // Grogol
}

/** The feed's code for one of ours. */
export function toFeedStationCode(stationCode: string): string {
  return FEED_STATION_CODES[stationCode] ?? stationCode
}

const OUR_STATION_CODES: Record<string, string> = Object.fromEntries(
  Object.entries(FEED_STATION_CODES).map(([ours, feed]) => [feed, ours])
)

/** Our code for one of the feed's. */
export function fromFeedStationCode(feedStationCode: string): string {
  return OUR_STATION_CODES[feedStationCode] ?? feedStationCode
}

/** API line names to our lines. */
const WELL_KNOWN_LINE_KEY: Record<string, Line> = {
  'COMMUTER LINE CIKARANG': CIKARANG_LINE,
  'COMMUTER LINE BOGOR': BOGOR_LINE,
  'COMMUTER LINE BST': APT_CGK_LINE,
  'COMMUTER LINE TANJUNGPRIUK': TANJUNG_PRIOK_LINE,
  'COMMUTER LINE TANGERANG': TANGERANG_LINE,
  'COMMUTER LINE RANGKASBITUNG': RANGKASBITUNG_LINE
}

export function tryGetFormattedName(code: string, stationName: string) {
  const wellKnownName = WELL_KNOWN_STATION_NAMES[code]
  if (wellKnownName) return wellKnownName

  // Capitalize each word. Drop empty tokens, or stray spaces become "undefined".
  return stationName.split(/\s+/g)
    .filter(word => word.length > 0)
    .map(word => word === 'UNIV.' ? 'Universitas' : `${word[0]}${word.toLowerCase().substring(1)}`)
    .join(' ')
}

export function getLineInfoFromAPIName(lineName: string) {
  return WELL_KNOWN_LINE_KEY[lineName]
}

export function getLineInfoByLineCode(lineCode: string) {
  return LINES.find(line => line.lineCode === lineCode)
}
