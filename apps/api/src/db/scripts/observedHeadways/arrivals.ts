import type { LineTopology } from '../../data/topology'
import type { Dir, Obs } from './snapshots'

/** Station id to index along the path, per direction and line. */
export type StopOrder = Map<string, Record<Dir, Map<string, number>>>

type TopologyLine = Pick<LineTopology, 'operator' | 'lineCode' | 'path' | 'pathReverse'>

export function buildOrder(topology: readonly TopologyLine[]): StopOrder {
  const order: StopOrder = new Map()
  for (const line of topology) {
    if (line.operator !== 'TJ') continue
    const reverse = line.pathReverse ?? [...line.path].reverse()
    order.set(line.lineCode, {
      F: new Map(line.path.filter(s => !s.passThrough).map((s, i) => [s.station, i])),
      R: new Map(reverse.filter(s => !s.passThrough).map((s, i) => [s.station, i]))
    })
  }
  return order
}

export interface ArrivalOptions {
  /** Ignore observations farther apart than this. Keep it generous; a standing bus goes quiet for minutes. */
  maxObsGapMs: number
  /** Credit stops passed between two observations. Wrong for express variants. */
  interpolate: boolean
  /** Keep only arrivals at these times. */
  keep?: (t: number) => boolean
}

export const DEFAULT_ARRIVAL_OPTIONS: ArrivalOptions = { maxObsGapMs: 300_000, interpolate: true }

export interface TransitionStats {
  transitions: number
  adjacent: number
  jump: number
  unknownStop: number
  wideGap: number
  routeChange: number
  ambiguousDir: number
}

export const emptyStats = (): TransitionStats => ({ transitions: 0, adjacent: 0, jump: 0, unknownStop: 0, wideGap: 0, routeChange: 0, ambiguousDir: 0 })

/** One bus passing one stop. */
export interface Passing {
  route: string
  dir: Dir
  stop: string
  /** Index along the direction's stop order. */
  index: number
  t: number
  /** Stops passed in this observation interval. Above 1, the time was interpolated. */
  span: number
}

/** Read arrivals off changes in a bus's `next_stops`. `list` is one bus, oldest first. */
export function extractPassings(
  list: readonly Obs[],
  order: StopOrder,
  options: ArrivalOptions,
  stats: TransitionStats = emptyStats()
): Passing[] {
  const out: Passing[] = []
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1]!, b = list[i]!
    if (!a.next || !b.next || a.next === b.next) continue
    stats.transitions++
    if (a.route !== b.route) {
      stats.routeChange++
      continue
    }
    const ord = order.get(a.route)!
    if (b.t - a.t > options.maxObsGapMs) {
      stats.wideGap++
      continue
    }
    const step = (d: Dir) => ord[d].get(b.next)! - ord[d].get(a.next)!
    const dirs = (['F', 'R'] as Dir[]).filter((d) => {
      const ia = ord[d].get(a.next), ib = ord[d].get(b.next)
      return ia !== undefined && ib !== undefined && ib > ia
    })
    if (dirs.length === 0) {
      stats.unknownStop++
      continue
    }
    // Both directions fit only on loops: take the tighter step, drop ties.
    dirs.sort((x, y) => step(x) - step(y))
    if (dirs.length > 1 && step(dirs[0]!) === step(dirs[1]!)) {
      stats.ambiguousDir++
      continue
    }
    const d = dirs[0]!
    const n = step(d)
    if (n === 1) stats.adjacent++
    else stats.jump++
    const byIndex = [...ord[d]].sort((x, y) => x[1] - y[1]).map(([station]) => station)
    const from = ord[d].get(a.next)!
    const passed = options.interpolate ? byIndex.slice(from, from + n) : [a.next]
    passed.forEach((stop, k) => {
      const t = a.t + ((k + 0.5) / passed.length) * (b.t - a.t)
      if (options.keep && !options.keep(t)) return
      out.push({ route: a.route, dir: d, stop, index: from + k, t, span: passed.length })
    })
  }
  return out
}

/** Passing times (ms) per `${line}@TJ-${stop}@${dir}`. */
export function extractArrivals(
  series: Iterable<Obs[]>,
  order: StopOrder,
  options: ArrivalOptions
): { arrivals: Map<string, number[]>, stats: TransitionStats } {
  const stats = emptyStats()
  const arrivals = new Map<string, number[]>()
  for (const list of series) {
    for (const p of extractPassings(list, order, options, stats)) {
      const key = `${p.route}@TJ-${p.stop}@${p.dir}`
      let times = arrivals.get(key)
      if (!times) arrivals.set(key, times = [])
      times.push(p.t)
    }
  }
  return { arrivals, stats }
}
