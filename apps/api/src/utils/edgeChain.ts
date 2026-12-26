import type { LineTopology, Stop } from '../db/data/topology'

/**
 * One adjacency to turn into edges. `via` lists stops passed without calling, so the hop is priced
 * over its track.
 */
export interface Hop {
  from: Stop
  to: Stop
  via: Stop[]
  bothWays: boolean
  /** Which walk made a one-way hop. */
  direction?: 'forward' | 'reverse'
}

/**
 * Hops of a stop list, honouring `Stop.serves` and `Stop.passThrough`. A list with a one-way stop
 * is walked once per direction.
 */
export function chainHops(stops: Stop[]): Hop[] {
  const ends = [stops[0], stops[stops.length - 1]]
  const unserved = ends.find(s => s?.passThrough)
  if (unserved) {
    throw new Error(`${unserved.station} is passed through but sits at the end of the list, so there is nothing to bridge to`)
  }

  if (!stops.some(s => s.serves)) {
    return walk(stops, 'forward').map(({ from, to, via }) => ({ from, to, via, bothWays: true }))
  }

  const stranded = ends.find(s => s?.serves)
  if (stranded) {
    throw new Error(`${stranded.station} is served one way only but sits at the end of the list, so there is nothing to bridge to`)
  }
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1]!
    const b = stops[i]!
    if (a.serves && a.serves === b.serves) {
      throw new Error(`${a.station} and ${b.station} are both skipped in the same direction; model a skip-stop run like line A instead`)
    }
  }

  return [
    ...walk(stops, 'forward'),
    ...walk([...stops].reverse(), 'reverse')
  ]
}

function walk(ordered: Stop[], direction: 'forward' | 'reverse'): Hop[] {
  const hops: Hop[] = []
  let from = ordered[0]!
  let via: Stop[] = []
  for (const stop of ordered.slice(1)) {
    if (stop.passThrough || (stop.serves && stop.serves !== direction)) {
      via.push(stop)
      continue
    }
    hops.push({ from, to: stop, via, bothWays: false, direction })
    from = stop
    via = []
  }
  return hops
}

/** A line's `path`, then each branch from junction to closure. Not for `pathReverse` lines. */
export function stopLists(line: LineTopology): Stop[][] {
  const byCode = new Map<string, Stop>()
  for (const s of line.path) byCode.set(s.station, s)
  for (const b of line.branches ?? []) for (const s of b.path) byCode.set(s.station, s)
  return [
    line.path,
    ...(line.branches ?? []).map((br) => {
      const junction = byCode.get(br.fromStation)
      const close = br.closeTo ? byCode.get(br.closeTo) : undefined
      return [...(junction ? [junction] : []), ...br.path, ...(close ? [close] : [])]
    })
  ]
}

/**
 * U-turns a one-way stop creates, as (from, via, to). Both are two trains, so they cost a boarding.
 * See SERVICE_BREAKS.
 */
export function oneWayTurns(line: LineTopology): { from: string, via: string, to: string }[] {
  if (line.pathReverse) return []
  const turns: { from: string, via: string, to: string }[] = []
  for (const list of stopLists(line)) {
    const hops = chainHops(list).filter(h => !h.bothWays)
    for (const into of hops) {
      for (const out of hops) {
        if (out.from !== into.to || out.direction === into.direction || out.to === into.from) continue
        turns.push({ from: into.from.station, via: into.to.station, to: out.to.station })
      }
    }
  }
  return turns
}
