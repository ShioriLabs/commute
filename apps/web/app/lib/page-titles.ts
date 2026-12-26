/**
 * Tab titles, shared with functions/_middleware.ts. Google indexes the rendered title, so both must
 * match. Never import anything here.
 */

/** The words people search. `mode` is "KRL", never "Commuter Line". */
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

/**
 * The static pages' copy, for meta() and the middleware. Without a matching description, Google
 * quotes the UI. Keep both "KRL" and "Commuter Line".
 */
export const HOME_PAGE_TITLE = `Commute - Jadwal & Tarif KRL, MRT, LRT & TransJakarta`
export const HOME_PAGE_DESCRIPTION = 'Cek jadwal kereta, tarif, dan peta integrasi KRL Commuter Line, MRT, LRT, dan TransJakarta se-Jabodetabek. Simpen stasiun langgananmu, sekali buka langsung keliatan jam berangkatnya'

/** /fare without a pair. */
export const FARE_PAGE_TITLE = `Cek Tarif KRL, MRT, LRT & TransJakarta${SUFFIX}`
export const FARE_PAGE_DESCRIPTION = 'Cek tarif KRL Commuter Line, MRT, LRT, dan TransJakarta se-Jabodetabek kagak pake ribet, biar pas tap out kagak pake drama saldo kurang'

export const MAP_PAGE_TITLE = `Peta Integrasi KRL, MRT & LRT Jabodetabek${SUFFIX}`
export const MAP_PAGE_DESCRIPTION = 'Cek peta integrasi KRL, MRT, LRT, dan Transjakarta se-Jabodetabek, kagak pake ribet'

/** "Jadwal KRL Stasiun Rawa Buaya - Commute", or with the code while loading. */
export function stationPageTitle(operator: string, name: string | null, code: string): string {
  const { mode, stop } = vocabFor(operator)
  return name
    ? `Jadwal ${mode} ${stop} ${name}${SUFFIX}`
    : `Jadwal ${mode} ${code.toUpperCase()}${SUFFIX}`
}

/** The user's wording; keep it, without a full stop. */
export function stationPageDescription(operator: string, name: string): string {
  const { mode, stop } = vocabFor(operator)
  return `Cek jadwal lengkap ${mode} di ${stop} ${name} ${DESCRIPTION_RIFF}`
}

/** With every direction: "di Stasiun Daru arah Tanah Abang & Rangkasbitung". */
export function timetablePageDescription(operator: string, name: string, destinations: string[]): string {
  return stationPageDescription(operator, destinations.length > 0 ? `${name} arah ${listDestinations(destinations)}` : name)
}

/** Ends the station, line and hub descriptions. */
const DESCRIPTION_RIFF = 'kagak pake ribet dan gratis di Commute, aplikasi jadwal kereta buat anak Jakarta'

/** "Cek rute, 24 stasiun, dan jam keberangkatan Lin Bogor (KAI Commuter)". */
export function linePageDescription(lineName: string, operatorName: string, stationCount: number): string {
  return `Cek rute, ${stationCount} stasiun, dan jam keberangkatan ${lineName} (${operatorName}) ${DESCRIPTION_RIFF}`
}

/** "Cek jadwal kereta di Dukuh Atas". A directional hub is a halte, never "stasiun terintegrasi". */
export function hubPageDescription(name: string, kind: HubTitleKind, memberNames: string): string {
  if (kind === 'directional') {
    const base = `Cek jadwal bus di Halte ${name} ${DESCRIPTION_RIFF}`
    return memberNames ? `${base}. Dua arah: ${memberNames}` : base
  }
  return memberNames
    ? `Cek jadwal kereta di ${name} ${DESCRIPTION_RIFF}. Stasiun terintegrasi: ${memberNames}`
    : `Cek jadwal kereta di stasiun terintegrasi ${name} ${DESCRIPTION_RIFF}`
}

/** "Tanah Abang & Rangkasbitung", or "…, dll" above `max`. */
function listDestinations(names: string[], max = Infinity): string {
  if (names.length > max) return `${names.slice(0, max).join(', ')}, dll`
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`
}

/** "Jadwal Lengkap KRL Stasiun Daru arah Tanah Abang & Rangkasbitung - Commute". */
export function timetablePageTitle(operator: string, name: string | null, code: string, destinations: string[] = []): string {
  const { mode, stop } = vocabFor(operator)
  const towards = destinations.length > 0 ? ` arah ${listDestinations(destinations, 3)}` : ''
  return name
    ? `Jadwal Lengkap ${mode} ${stop} ${name}${towards}${SUFFIX}`
    : `Jadwal Lengkap ${mode} ${code.toUpperCase()}${SUFFIX}`
}

/** "Jadwal & Rute KRL Lin Tangerang - Commute". TJ leads with its number. */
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

/** "Jadwal Kereta Dukuh Atas". Also the crawler's <h1>. */
export function hubHeading(name: string, kind: HubTitleKind): string {
  return kind === 'directional' ? `Jadwal Bus Halte ${name}` : `Jadwal Kereta ${name}`
}

/** "Jadwal Kereta Dukuh Atas - Pumpunan Moda - Commute". No kind for a directional halte. */
export function hubPageTitle(name: string, kind: HubTitleKind): string {
  const heading = hubHeading(name, kind)
  return kind === 'directional'
    ? `${heading}${SUFFIX}`
    : `${heading} - ${HUB_KIND_LABEL[kind] ?? HUB_KIND_LABEL.integrated}${SUFFIX}`
}
