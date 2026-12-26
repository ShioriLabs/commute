import { sharedKey, tjChains, tjHopLines, type Dir, type TjChain } from '../../../utils/tjHops'
import { linesOffOn } from '../../../utils/service-days'
import type { Cell, DayType } from './aggregate'
import { RUNTIME_BLOCKS } from './dayTrips'
import { wibHour } from './health'

// Measure how unevenly buses come where several TJ lines share a stretch. The merged headway is
// just 1 / Σ(1 / h_i); only the CV needs data. See docs/tj-observed-timings.md.

/** A stop, the way out, and the lines a rider can take from it. */
export interface SharedSet {
  /** Full station id. */
  stop: string
  /** Next stop, which gives the direction. */
  next: string
  /** Line codes, sorted. */
  lines: string[]
  /** `${line}@${stop}@${dir}` keys merged for this set. */
  members: string[]
}

export { sharedKey }

/** Every set of lines the search can charge a shared wait for, per stop and first hop. */
export function enumerateSharedSets(chains: readonly TjChain[] = tjChains(), hopLines = tjHopLines()): SharedSet[] {
  const out = new Map<string, SharedSet>()
  for (const chain of chains) {
    for (let i = 0; i < chain.hops.length; i++) {
      const [stop, next] = chain.hops[i]!
      let lines = new Map(hopLines.get(`${chain.hops[i]![0]}>${chain.hops[i]![1]}`) ?? [])
      for (let k = i; k < chain.hops.length && lines.size >= 2; k++) {
        if (k > i) {
          const onHop = hopLines.get(`${chain.hops[k]![0]}>${chain.hops[k]![1]}`)
          lines = new Map([...lines].filter(([line]) => onHop?.has(line)))
          if (lines.size < 2) break
        }
        const key = sharedKey(stop, next, [...lines.keys()])
        if (out.has(key)) continue
        const sorted = [...lines.keys()].sort()
        out.set(key, { stop, next, lines: sorted, members: sorted.map(line => `${line}@${stop}@${lines.get(line) as Dir}`) })
      }
    }
  }
  return [...out.values()]
}

export const blockAt = (t: number) => {
  const hour = wibHour(t)
  return RUNTIME_BLOCKS.findIndex(([a, b]) => hour >= a && hour < b)
}

/** What gap cells need of the day's unhealthy time. */
export interface Unhealthy {
  contains: (t: number) => boolean
  overlaps: (a: number, b: number) => boolean
}

/**
 * Gaps between arrivals of the merged stream, per block, as `[n, g, Σh, Σh²]`. Drop gaps over
 * unhealthy time.
 */
export function mergedCells(
  arrivals: ReadonlyMap<string, readonly number[]>,
  sets: readonly SharedSet[],
  unhealthy: Unhealthy
): Record<string, Record<number, Cell>> {
  const out: Record<string, Record<number, Cell>> = {}
  for (const set of sets) {
    const times = set.members.flatMap(key => arrivals.get(key) ?? []).sort((a, b) => a - b)
    if (times.length < 2) continue
    const byBlock: Record<number, Cell> = {}
    const cell = (t: number): Cell => byBlock[blockAt(t)] ??= [0, 0, 0, 0]
    for (let i = 0; i < times.length; i++) {
      const t = times[i]!
      if (!unhealthy.contains(t)) cell(t)[0]++
      if (i === 0 || unhealthy.overlaps(times[i - 1]!, t)) continue
      const h = (t - times[i - 1]!) / 1000
      const c = cell(t)
      c[1]++
      c[2] += h
      c[3] += h * h
    }
    if (Object.values(byBlock).some(c => c[1] > 0)) out[sharedKey(set.stop, set.next, set.lines)] = byBlock
  }
  return out
}

/** The lines of a set that run on a day type. The search pools only these. */
export function linesRunning(dayType: DayType, lines: readonly string[]): string[] {
  const days = dayType === 'WD' ? ['WD'] as const : ['SAT', 'SUN'] as const
  return lines.filter(line => days.some(day => !linesOffOn(day).has(line)))
}

/**
 * Name each cell by the lines that run that day, or the search misses it. A line that is off adds
 * no arrivals, so the CV stands. Drop sets left with one line. A cell measured under its final name
 * wins.
 */
export function keyByRunningLines(cv: ReadonlyMap<string, number>): Map<string, number> {
  const out = new Map<string, number>()
  for (const [key, value] of cv) {
    const [stretch, lines] = key.split('|') as [string, string]
    const running = linesRunning(key.slice(0, 2) as DayType, lines.split(','))
    if (running.length < 2) continue
    const name = `${stretch}|${running.join(',')}`
    if (name === key || !cv.has(name)) out.set(name, value)
  }
  return out
}

/** Gaps needed to ship a CV. */
export const MIN_SHARED_GAPS = 30

/** CV of merged gaps per day type and block. Never pool across blocks; it fakes uneven service. */
export function pooledSharedCv(days: readonly { dayType: DayType, cells: Record<string, Record<number, Cell>> }[]): Map<string, number> {
  const sums = new Map<string, [g: number, sumH: number, sumH2: number]>()
  const add = (id: string, c: Cell) => {
    const acc = sums.get(id) ?? [0, 0, 0]
    acc[0] += c[1]
    acc[1] += c[2]
    acc[2] += c[3]
    sums.set(id, acc)
  }
  for (const day of days) {
    for (const [key, blocks] of Object.entries(day.cells)) {
      for (const [block, c] of Object.entries(blocks)) {
        add(`${day.dayType}:${block}:${key}`, c)
      }
    }
  }
  const out = new Map<string, number>()
  for (const [id, [g, sumH, sumH2]] of sums) {
    if (g < MIN_SHARED_GAPS || sumH <= 0) continue
    const mean = sumH / g
    out.set(id, Math.sqrt(Math.max(0, sumH2 / g - mean * mean)) / mean)
  }
  return out
}
