import { type Operator, OPERATORS } from '@commute/constants'
import type { PublicStation } from 'db/repositories/stations'
import type { Line } from 'models/line'
import { lineKey } from 'utils/ids'
import { ALL_LINES, getLineByOperator } from 'utils/line'
import { getOperatorByCode } from 'utils/operator'
import { searchAliases } from 'utils/search-aliases'
import { DEFAULT_MINUTES, MAX_LINK_LENGTH, MAX_MINUTES, MAX_NOTE_LENGTH } from './commands'

// What the command options accept. Discord doesn't hold anyone to the suggestions, so check every
// value again on arrival.

/** Discord's limits. */
const MAX_CHOICES = 25
const MAX_CHOICE_LENGTH = 100

export interface Choice {
  name: string
  value: string
}

/** A whole operator when `line` is null. */
export interface LineTarget {
  operator: Operator
  line: Line | null
}

/** What people call an operator besides its name. */
const OPERATOR_NICKNAMES: Partial<Record<Operator, string>> = {
  KCI: 'krl kai',
  TJ: 'tije busway brt',
  APCGK: 'skytrain'
}

/** `Lin Bogor, Commuter Line`, or `TransJakarta 1 (Blok M - Kota)`. */
export function describeLine({ operator, line }: LineTarget): string {
  const { name, mode } = OPERATORS[operator]
  if (!line) return name
  return mode === 'BUS' ? `${name} ${line.lineCode} (${line.name})` : `${line.name}, ${name}`
}

const TARGETS = (Object.keys(ALL_LINES) as Operator[]).filter(operator => operator !== 'NUL')

const LINE_CHOICES = [
  ...TARGETS.map(operator => ({ operator, line: null })),
  ...TARGETS.flatMap(operator => ALL_LINES[operator].map(line => ({ operator, line })))
].map((target: LineTarget) => ({
  name: target.line ? describeLine(target) : `${describeLine(target)} (semua lin)`,
  value: target.line ? lineKey(target.operator, target.line.lineCode) : target.operator,
  code: target.line?.lineCode.toLowerCase(),
  keywords: `${describeLine(target)} ${target.operator} ${OPERATOR_NICKNAMES[target.operator] ?? ''}`.toLowerCase()
}))

const wordsOf = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean)

const toChoice = ({ name, value }: Choice): Choice => ({ name: name.slice(0, MAX_CHOICE_LENGTH), value })

/** Lines whose name has every word typed. An exact line code goes first. */
export function suggestLines(query: string): Choice[] {
  const words = wordsOf(query)
  const isExact = (code: string | undefined) => code !== undefined && words.includes(code)
  return LINE_CHOICES
    .filter(({ code, keywords }) => words.every(word => word === code || keywords.includes(word)))
    .sort((a, b) => Number(isExact(b.code)) - Number(isExact(a.code)))
    .slice(0, MAX_CHOICES)
    .map(toChoice)
}

export function parseLine(value: unknown): LineTarget | null {
  if (typeof value !== 'string') return null
  const [code = '', lineCode] = value.split(':')
  const operator = getOperatorByCode(code)
  if (!operator || operator.code === 'NUL') return null
  if (lineCode === undefined) return { operator: operator.code, line: null }

  const line = getLineByOperator(operator.code, lineCode)
  return line && { operator: operator.code, line }
}

export function isOnLine(station: PublicStation, { operator, line }: LineTarget): boolean {
  return station.operator === operator
    && (line === null || station.lines.includes(lineKey(operator, line.lineCode)))
}

/** Stations of the chosen line by name or nickname. Names starting with the query go first. */
export function suggestStations(query: string, target: LineTarget, stations: PublicStation[]): Choice[] {
  const words = wordsOf(query)
  const start = words.join(' ')
  const onLine = stations.filter(station => isOnLine(station, target))

  // Haltes for each direction can share a name; the official one tells them apart.
  const counts = new Map<string, number>()
  for (const { name } of onLine) counts.set(name, (counts.get(name) ?? 0) + 1)

  return onLine
    .filter((station) => {
      const names = [station.name, station.officialName, station.code, ...searchAliases(station.id, station.name)]
        .join(' ').toLowerCase()
      return words.every(word => names.includes(word))
    })
    .sort((a, b) =>
      Number(b.name.toLowerCase().startsWith(start)) - Number(a.name.toLowerCase().startsWith(start))
      || a.name.localeCompare(b.name))
    .slice(0, MAX_CHOICES)
    .map(({ id, name, officialName }) => toChoice({
      name: counts.get(name) === 1 || officialName === name ? name : `${name} (${officialName})`,
      value: id
    }))
}

export function parseNote(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const note = value.trim().replace(/\s+/g, ' ')
  return note !== '' && note.length <= MAX_NOTE_LENGTH ? note : null
}

/** `https` links only, without credentials. */
export function parseLink(value: unknown): string | null {
  if (typeof value !== 'string' || !URL.canParse(value)) return null
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password) return null
  return url.href.length <= MAX_LINK_LENGTH ? url.href : null
}

export function parseMinutes(value: unknown): number | null {
  if (value === undefined) return DEFAULT_MINUTES
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= MAX_MINUTES ? value as number : null
}
