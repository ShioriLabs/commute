import { TOPOLOGY, type LineTopology } from '../db/data/topology'
import { chainHops, stopLists } from './edgeChain'

/** Same as `Dir` in observedHeadways/snapshots.ts, which runtime code can't import. */
export type Dir = 'F' | 'R'

// TransJakarta's directed hops, built as generateEdgesSQL builds edges. F follows `path`, R follows
// `pathReverse` or `path` backwards.

/** One line-direction's hops, in travel order. */
export interface TjChain {
  lineCode: string
  dir: Dir
  hops: [from: string, to: string][]
}

const id = (code: string) => `TJ-${code}`

/** A line's chains, F then R per stop list. Exported for tests. */
export function chainsOf(line: LineTopology): TjChain[] {
  if (line.pathReverse) {
    return [
      { lineCode: line.lineCode, dir: 'F', hops: chainHops(line.path).map(h => [id(h.from.station), id(h.to.station)]) },
      { lineCode: line.lineCode, dir: 'R', hops: chainHops(line.pathReverse).map(h => [id(h.from.station), id(h.to.station)]) }
    ]
  }
  return stopLists(line).flatMap((list) => {
    const hops = chainHops(list)
    const forward = hops.filter(h => h.bothWays || h.direction === 'forward')
    const reverse = hops.filter(h => h.bothWays || h.direction === 'reverse')
    return [
      { lineCode: line.lineCode, dir: 'F' as const, hops: forward.map((h): [string, string] => [id(h.from.station), id(h.to.station)]) },
      {
        lineCode: line.lineCode,
        dir: 'R' as const,
        hops: reverseChain(reverse)
      }
    ]
  })
}

/** A list's R hops in travel order. Flip both-ways hops; keep a one-way walk as is. */
function reverseChain(hops: ReturnType<typeof chainHops>): [string, string][] {
  if (!hops.some(h => h.bothWays)) return hops.map(h => [id(h.from.station), id(h.to.station)])
  return hops.map((h): [string, string] => [id(h.to.station), id(h.from.station)]).reverse()
}

let chains: TjChain[] | undefined
let hopIndex: Map<string, Map<string, Dir>> | undefined

/** Every TJ chain. Branches are their own. */
export function tjChains(): TjChain[] {
  return chains ??= TOPOLOGY.filter(line => line.operator === 'TJ').flatMap(chainsOf)
}

/** `${from}>${to}` to line code to direction. */
export function tjHopLines(): Map<string, Map<string, Dir>> {
  if (hopIndex) return hopIndex
  hopIndex = new Map()
  for (const chain of tjChains()) {
    for (const [from, to] of chain.hops) {
      const key = `${from}>${to}`
      let lines = hopIndex.get(key)
      if (!lines) hopIndex.set(key, lines = new Map())
      lines.set(chain.lineCode, chain.dir)
    }
  }
  return hopIndex
}

/** Key of a shared stretch: stop, next stop and sorted lines, as in headways.shared.ts. */
export const sharedKey = (stop: string, next: string, lines: readonly string[]) => `${stop}>${next}|${[...lines].sort().join(',')}`

/** The direction a line runs `from -> to`, if any. */
export const tjDirOf = (lineCode: string, from: string, to: string): Dir | undefined =>
  tjHopLines().get(`${from}>${to}`)?.get(lineCode)
