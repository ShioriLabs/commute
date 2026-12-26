import type { Line } from '@commute/schemas'
import { DEPRIORITIZED_LINES } from '@commute/constants'

/** Split a TJ code to sort it. `L13E` sorts with 13; `PRJ2` has no number. */
function parseTJCode(code: string): { num: number, suffix: string } {
  const m = code.match(/^L?(\d+)([A-Z]*)$/)
  if (!m) return { num: Number.POSITIVE_INFINITY, suffix: code } // PRJ2 and the like go last
  return { num: Number(m[1]), suffix: m[2] ?? '' }
}

/** By number, then letter: 6, 6A, 6B, 13. Codes without a number go last. */
export function compareTJLineCode(a: string, b: string): number {
  const pa = parseTJCode(a)
  const pb = parseTJCode(b)
  if (pa.num !== pb.num) return pa.num - pb.num
  if (pa.suffix !== pb.suffix) return pa.suffix.localeCompare(pb.suffix)
  return a.localeCompare(b) // for a stable order
}

/** Shuttles for the Jakarta fair. Hidden, not deleted. */
const HIDDEN_TJ_CODES = new Set(['PRJ2', 'PRJ3'])

/** TJ by number, without the fair shuttles. Others keep their order. */
export function sortLinesForDisplay(lines: readonly Line[], operator?: string): Line[] {
  if (operator !== 'TJ') return [...lines]
  return lines
    .filter(line => !HIDDEN_TJ_CODES.has(line.lineCode))
    .sort((a, b) => compareTJLineCode(a.lineCode, b.lineCode))
}

/** For hubs: TJ lines last, by number. */
export function sortMixedLinesForDisplay<T extends { lineCode: string, operator: string }>(lines: readonly T[]): T[] {
  const tj = lines
    .filter(line => line.operator === 'TJ' && !HIDDEN_TJ_CODES.has(line.lineCode))
    .sort((a, b) => compareTJLineCode(a.lineCode, b.lineCode))
  return [...lines.filter(line => line.operator !== 'TJ'), ...tj]
}

/** The same for keys (`TJ:6A`), so lists sort before the dictionary loads. */
export function sortLineKeysForDisplay(keys: readonly string[], operator?: string): string[] {
  if (operator !== 'TJ') return [...keys]
  return keys
    .filter(key => !HIDDEN_TJ_CODES.has(codeOfKey(key)))
    .sort((a, b) => compareTJLineCode(codeOfKey(a), codeOfKey(b)))
}

/** `TJ:6A` to `6A` */
function codeOfKey(key: string): string {
  return key.split(':')[1] ?? key
}

/** Move thin services to the end. */
export function deprioritizeLines<T>(items: readonly T[], keyOf: (item: T) => string, operator?: string | null, stationCode?: string | null): T[] {
  const last = operator && stationCode ? DEPRIORITIZED_LINES[`${operator}:${stationCode.toUpperCase()}`] : undefined
  if (!last) return [...items]
  return [...items.filter(item => !last.includes(keyOf(item))), ...items.filter(item => last.includes(keyOf(item)))]
}
