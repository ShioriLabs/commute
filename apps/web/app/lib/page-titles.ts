/*
 * Tab titles for the station, line, hub and timetable pages.
 *
 * Shared by the app and functions/_middleware.ts, because Google runs the SPA:
 * the title it indexes is whatever the route's meta() and document.title leave
 * behind, not the crawler title the middleware rewrote into the shell. When the
 * two disagreed, every station ranked as "Rawa Buaya - Commute", without the
 * "Jadwal KRL" people actually type. One function per page keeps both sides on
 * the same words.
 *
 * Kept free of imports, so the Pages Function bundle stays dependency-free.
 */

/*
 * Per-operator search vocabulary. `mode` is the short term people search
 * ("KRL", not "Commuter Line"); `vehicle` is the vehicle noun and `stop` the
 * stop noun. Unknown operators fall back to generic rail words.
 */
export interface OperatorVocab {
  mode: string
  vehicle: string
  stop: string
}

const OPERATOR_VOCAB: Record<string, OperatorVocab> = {
  KCI: { mode: 'KRL', vehicle: 'kereta', stop: 'Stasiun' },
  MRTJ: { mode: 'MRT', vehicle: 'kereta', stop: 'Stasiun' },
  LRTJ: { mode: 'LRT', vehicle: 'kereta', stop: 'Stasiun' },
  LRTJBDB: { mode: 'LRT', vehicle: 'kereta', stop: 'Stasiun' },
  TJ: { mode: 'TransJakarta', vehicle: 'bus', stop: 'Halte' },
  APCGK: { mode: 'Kalayang', vehicle: 'kereta', stop: 'Stasiun' }
}
const GENERIC_VOCAB: OperatorVocab = { mode: 'kereta', vehicle: 'kereta', stop: 'Stasiun' }

export function vocabFor(operator: string): OperatorVocab {
  return OPERATOR_VOCAB[operator.toUpperCase()] ?? GENERIC_VOCAB
}

const SUFFIX = ' - Commute'

/*
 * Copy for the static pages: home, fare and map. Each route's meta() sets
 * these AND the middleware puts them in the crawler shell, because Google
 * indexes the rendered page. Without a description that matches the query,
 * Google quoted UI text instead ("Klik tombol Mau ke mana?…", "DariPilih
 * stasiun. KeTARawa Buaya…"). People search "tarif KRL" more than "Commuter
 * Line", but both show up in queries, so the copy has both.
 */
export const HOME_PAGE_TITLE = `Commute - Jadwal & Tarif KRL, MRT, LRT & TransJakarta`
export const HOME_PAGE_DESCRIPTION = 'Cek jadwal kereta, tarif, dan peta integrasi KRL Commuter Line, MRT, LRT, dan TransJakarta se-Jabodetabek. Simpen stasiun langgananmu, sekali buka langsung keliatan jam berangkatnya'

/** /fare before a pair is picked. */
export const FARE_PAGE_TITLE = `Cek Tarif KRL, MRT, LRT & TransJakarta${SUFFIX}`
export const FARE_PAGE_DESCRIPTION = 'Cek tarif KRL Commuter Line, MRT, LRT, dan TransJakarta se-Jabodetabek kagak pake ribet, biar pas tap out kagak pake drama saldo kurang'

export const MAP_PAGE_TITLE = `Peta Integrasi KRL, MRT & LRT Jabodetabek${SUFFIX}`
export const MAP_PAGE_DESCRIPTION = 'Cek peta integrasi KRL, MRT, LRT, dan Transjakarta se-Jabodetabek, kagak pake ribet'

/**
 * "Jadwal KRL Stasiun Rawa Buaya - Commute". Before the station has loaded,
 * the route only knows the code: "Jadwal KRL RW - Commute".
 */
export function stationPageTitle(operator: string, name: string | null, code: string): string {
  const { mode, stop } = vocabFor(operator)
  return name
    ? `Jadwal ${mode} ${stop} ${name}${SUFFIX}`
    : `Jadwal ${mode} ${code.toUpperCase()}${SUFFIX}`
}

/**
 * The station page's description: "Cek jadwal lengkap KRL di
 * Stasiun Rawa Buaya kagak pake ribet dan gratis di Commute, aplikasi jadwal
 * kereta buat anak Jakarta". The user's wording, no trailing period.
 */
export function stationPageDescription(operator: string, name: string): string {
  const { mode, stop } = vocabFor(operator)
  return `Cek jadwal lengkap ${mode} di ${stop} ${name} ${DESCRIPTION_RIFF}`
}

/** The station description with every direction: "…di Stasiun Daru arah Tanah Abang & Rangkasbitung kagak pake ribet…" */
export function timetablePageDescription(operator: string, name: string, destinations: string[]): string {
  return stationPageDescription(operator, destinations.length > 0 ? `${name} arah ${listDestinations(destinations)}` : name)
}

/** The station description's sign-off, reused by the line and hub descriptions. */
const DESCRIPTION_RIFF = 'kagak pake ribet dan gratis di Commute, aplikasi jadwal kereta buat anak Jakarta'

/** "Cek rute, 24 stasiun, dan jam keberangkatan Lin Bogor (KAI Commuter) kagak pake ribet…" */
export function linePageDescription(lineName: string, operatorName: string, stationCount: number): string {
  return `Cek rute, ${stationCount} stasiun, dan jam keberangkatan ${lineName} (${operatorName}) ${DESCRIPTION_RIFF}`
}

/**
 * "Cek jadwal kereta di Dukuh Atas kagak pake ribet…. Stasiun terintegrasi: …".
 * A directional hub is one TransJakarta halte split by direction, so it talks
 * about buses and a halte, never "stasiun terintegrasi".
 */
export function hubPageDescription(name: string, kind: HubTitleKind, memberNames: string): string {
  if (kind === 'directional') {
    const base = `Cek jadwal bus di Halte ${name} ${DESCRIPTION_RIFF}`
    return memberNames ? `${base}. Dua arah: ${memberNames}` : base
  }
  return memberNames
    ? `Cek jadwal kereta di ${name} ${DESCRIPTION_RIFF}. Stasiun terintegrasi: ${memberNames}`
    : `Cek jadwal kereta di stasiun terintegrasi ${name} ${DESCRIPTION_RIFF}`
}

/** "Tanah Abang & Rangkasbitung", or "Jakarta Kota, Bogor, Bekasi, dll" when there are more than `max`. */
function listDestinations(names: string[], max = Infinity): string {
  if (names.length > max) return `${names.slice(0, max).join(', ')}, dll`
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`
}

/**
 * "Jadwal Lengkap KRL Stasiun Daru arah Tanah Abang & Rangkasbitung - Commute".
 * People search a station with where they're going ("jadwal krl daru tanah abang").
 */
export function timetablePageTitle(operator: string, name: string | null, code: string, destinations: string[] = []): string {
  const { mode, stop } = vocabFor(operator)
  const towards = destinations.length > 0 ? ` arah ${listDestinations(destinations, 3)}` : ''
  return name
    ? `Jadwal Lengkap ${mode} ${stop} ${name}${towards}${SUFFIX}`
    : `Jadwal Lengkap ${mode} ${code.toUpperCase()}${SUFFIX}`
}

/**
 * "Jadwal & Rute KRL Lin Tangerang - Commute". TransJakarta line names are
 * their termini ("Blok M - Kota"), so the route number leads:
 * "Jadwal & Rute TransJakarta 1 Blok M - Kota - Commute".
 */
export function linePageTitle(operator: string, lineCode: string, name: string | null): string {
  const { mode } = vocabFor(operator)
  const code = lineCode.toUpperCase()
  if (!name) return `Jadwal & Rute ${mode} ${code}${SUFFIX}`
  return operator.toUpperCase() === 'TJ'
    ? `Jadwal & Rute ${mode} ${code} ${name}${SUFFIX}`
    : `Jadwal & Rute ${mode} ${name}${SUFFIX}`
}

export type HubTitleKind = 'hub' | 'integrated' | 'directional'

const HUB_KIND_LABEL: Record<HubTitleKind, string> = {
  hub: 'Pumpunan Moda',
  integrated: 'Stasiun Terintegrasi',
  directional: 'Halte'
}

/** The hub page's heading, also its crawler <h1>: "Jadwal Kereta Dukuh Atas". */
export function hubHeading(name: string, kind: HubTitleKind): string {
  return kind === 'directional' ? `Jadwal Bus Halte ${name}` : `Jadwal Kereta ${name}`
}

/**
 * "Jadwal Kereta Dukuh Atas - Pumpunan Moda - Commute". A directional halte
 * drops the kind label, since "Jadwal Bus Halte X - Halte" says it twice.
 */
export function hubPageTitle(name: string, kind: HubTitleKind): string {
  const heading = hubHeading(name, kind)
  return kind === 'directional'
    ? `${heading}${SUFFIX}`
    : `${heading} - ${HUB_KIND_LABEL[kind] ?? HUB_KIND_LABEL.integrated}${SUFFIX}`
}
