import type { Hub, HubKind } from '@commute/schemas'
import { directionOf as directionWord } from 'utils/directional-stations'

// The hub sheet's switcher, without React. An `integrated` or `directional` hub is one place: a
// tile per operator, a pill per side. A `hub` is several places, so a list.

export type HubMember = Hub['members'][number]

export function isPlaceHub(kind: HubKind | null | undefined): boolean {
  return kind === 'integrated' || kind === 'directional'
}

export interface OperatorGroup {
  operator: string
  members: HubMember[]
}

/** In the API's order. */
export function groupByOperator(members: readonly HubMember[]): OperatorGroup[] {
  const groups: OperatorGroup[] = []
  for (const member of members) {
    const group = groups.find(g => g.operator === member.operator)
    if (group) group.members.push(member)
    else groups.push({ operator: member.operator, members: [member] })
  }
  return groups
}

/** "Kali Grogol Arah Utara" to "Arah Utara". Null when not split. */
export function directionLabel(member: HubMember): string | null {
  const word = directionWord(member.officialName)
  return word ? `Arah ${word}` : null
}

export type Heading = 'up' | 'down' | 'left' | 'right'

const HEADINGS: Record<string, Heading> = { utara: 'up', selatan: 'down', timur: 'right', barat: 'left' }

/** As on a map: north up, east right. */
export function headingOf(member: HubMember): Heading | null {
  const word = directionWord(member.officialName)
  return word ? HEADINGS[word.toLowerCase()] ?? null : null
}

/** The right-pointing arrow goes last, as on signs. The rest keep the API's order. */
export function orderDirections(members: readonly HubMember[]): HubMember[] {
  return members
    .filter(member => headingOf(member) !== null)
    .sort((a, b) => Number(headingOf(a) === 'right') - Number(headingOf(b) === 'right'))
}

/** KCI's airport line, only when it is the station's one line. Batu Ceper and Manggarai stay KRL. */
export function isAirportRail(member: HubMember): boolean {
  return member.operator === 'KCI' && member.lines.length > 0 && member.lines.every(line => line === 'KCI:A')
}

const SHORT_LABEL: Record<string, string> = {
  KCI: 'KRL',
  MRTJ: 'MRT',
  LRTJ: 'LRT',
  LRTJBDB: 'LRT',
  TJ: 'BRT',
  APCGK: 'APM'
}

/** A short label; never use logos. */
export function tileLabel(member: HubMember): string {
  if (isAirportRail(member)) return 'ARL'
  return SHORT_LABEL[member.operator] ?? member.operator
}

/** Never wrap inside these. */
const KEEP_TOGETHER = ['Soekarno-Hatta']

export function splitKeepTogether(name: string): { before: string, phrase: string, after: string } | null {
  const phrase = KEEP_TOGETHER.find(p => name.includes(p))
  if (!phrase) return null
  const index = name.indexOf(phrase)
  return { before: name.slice(0, index), phrase, after: name.slice(index + phrase.length) }
}

/** The member for `?m=` or a map tap, else the first. */
export function resolveMember(members: readonly HubMember[], id: string | null | undefined): HubMember | null {
  return members.find(member => member.id === id) ?? members[0] ?? null
}
