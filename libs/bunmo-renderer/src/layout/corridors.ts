import { segmentKey, type Line, type MapDoc } from '../model/types'
import { keepStraight } from './lanes'
import { untangle, type Passes } from './untangle'

/** A run of track used by the same set of lines, with one direction. */
export interface Corridor {
  id: number
  /** Node ids along the corridor; a closed one repeats its first. */
  nodes: string[]
  /** Line ids, left to right when facing along `nodes`. */
  order: string[]
  anchor: string
  /** For each segment, how far lines sit from the grid: positive is right of `nodes`. */
  offsets: Record<string, number>[]
}

export interface Corridors {
  list: Corridor[]
  /** By segment key: the corridor, its segment there, and whether it runs from the key's first node to its second. */
  bySegment: Map<string, { corridor: Corridor, index: number, forward: boolean }>
}

// Half the room a line takes beside another, measured on the FDTJ sheet:
// Bus pairs sit 22.5 apart and rail pairs 40.
const HALF_PITCH = { brt: 11.25, bus: 11.25, rail: 20, local: 20, highspeed: 20 }

export function buildCorridors(doc: MapDoc): Corridors {
  const linesBySegment = new Map<string, Line[]>()
  for (const line of doc.lines) {
    for (let i = 1; i < line.path.length; i++) {
      const key = segmentKey(line.path[i - 1], line.path[i])
      const users = linesBySegment.get(key)
      if (!users) linesBySegment.set(key, [line])
      else if (!users.includes(line)) users.push(line)
    }
  }
  const setKey = (key: string) => linesBySegment.get(key)!.map(l => l.id).join(',')

  // How many lines go straight from one segment into another at a node.
  const passes: Passes = new Map()
  const addPass = (node: string, a: string, b: string, line: string) => {
    if (a === b) return
    const at = `${node}#${a}`
    const nexts = passes.get(at) ?? passes.set(at, new Map()).get(at)!
    const who = nexts.get(b) ?? nexts.set(b, new Set()).get(b)!
    who.add(line)
  }
  for (const { path, id } of doc.lines) {
    const closed = path.length > 2 && path[0] === path[path.length - 1]
    for (let i = 1; i < path.length; i++) {
      const next = i + 1 < path.length ? path[i + 1] : closed ? path[1] : null
      if (next === null) continue
      const a = segmentKey(path[i - 1], path[i])
      const b = segmentKey(path[i], next)
      addPass(path[i], a, b, id)
      addPass(path[i], b, a, id)
    }
  }
  /** The segment that continues `key` past `node` with exactly the same lines. */
  const continuation = (node: string, key: string): string | null => {
    const nexts = passes.get(`${node}#${key}`)
    if (!nexts) return null
    const all = linesBySegment.get(key)!.length
    const fits = [...nexts].filter(([next, who]) => who.size === all && setKey(next) === setKey(key))
    if (fits.length !== 1) return null
    // It must be mutual, or a line crossing itself would fork the corridor.
    const back = [...passes.get(`${node}#${fits[0][0]}`)!].filter(([k, who]) => who.size === all && setKey(k) === setKey(key))
    return back.length === 1 ? fits[0][0] : null
  }
  const otherEnd = (key: string, node: string) => {
    const [a, b] = key.split('|')
    return a === node ? b : a
  }

  const visited = new Set<string>()
  const chains: { nodes: string[], keys: string[] }[] = []
  for (const start of [...linesBySegment.keys()].sort()) {
    if (visited.has(start)) continue
    visited.add(start)
    const [a, b] = start.split('|')
    const nodes = [a, b]
    const keys = [start]
    for (const end of ['tail', 'head'] as const) {
      for (;;) {
        const node = end === 'tail' ? nodes[nodes.length - 1] : nodes[0]
        const next = continuation(node, end === 'tail' ? keys[keys.length - 1] : keys[0])
        if (!next || visited.has(next)) break
        visited.add(next)
        if (end === 'tail') {
          keys.push(next)
          nodes.push(otherEnd(next, node))
        } else {
          keys.unshift(next)
          nodes.unshift(otherEnd(next, node))
        }
      }
    }
    chains.push({ nodes, keys })
  }

  // Orientation from position, never from the order things were drawn in.
  const rank = (id: string) => doc.nodes[id].x * 1e6 + doc.nodes[id].y
  for (const chain of chains) {
    const first = rank(chain.nodes[0])
    const last = rank(chain.nodes[chain.nodes.length - 1])
    const reverse = first === last
      ? rank(chain.nodes[1]) > rank(chain.nodes[chain.nodes.length - 2])
      : first > last
    if (reverse) {
      chain.nodes.reverse()
      chain.keys.reverse()
    }
  }
  orientTogether(doc, chains, linesBySegment)

  const list: Corridor[] = []
  const bySegment: Corridors['bySegment'] = new Map()
  const strands = chains.map(({ nodes, keys }) => ({ nodes, keys, ...arrange(doc, keys, nodes, linesBySegment.get(keys[0])!) }))
  const wishes = untangle(doc, strands, passes)
  strands.forEach(({ nodes, keys, order, anchor }, id) => {
    const corridor: Corridor = { id, nodes, order, anchor, offsets: keys.map(() => ({})) }
    list.push(corridor)
    keys.forEach((key, i) => bySegment.set(key, { corridor, index: i, forward: key.startsWith(`${nodes[i]}|`) }))
  })
  const types = new Map(doc.lines.map(l => [l.id, l.type]))
  const halfPitch = (line: string) => HALF_PITCH[types.get(line)!]
  keepStraight(doc, { list, bySegment }, strands, wishes, (a, b) => halfPitch(a) + halfPitch(b))
  // On its own, the line nearest the grid is the one to show as staying on it.
  strands.forEach(({ fixed }, id) => {
    const { order, offsets } = list[id]
    const away = (line: string) => offsets.reduce((sum, o) => sum + Math.abs(o[line]), 0)
    if (!fixed) list[id].anchor = order.reduce((best, line) => away(line) < away(best) ? line : best, list[id].anchor)
  })
  return { list, bySegment }
}

/** Points neighbouring corridors the same way, so lines keep their side where one joins or leaves. */
function orientTogether(doc: MapDoc, chains: { nodes: string[], keys: string[] }[], linesBySegment: Map<string, Line[]>) {
  const chainOf = new Map<string, number>()
  chains.forEach((c, i) => c.keys.forEach(k => chainOf.set(k, i)))
  // votes[i][j] > 0: most lines run through i and j in the same sense.
  const votes = chains.map(() => new Map<number, number>())
  const sense = (key: string, from: string) => {
    const chain = chains[chainOf.get(key)!]
    return chain.nodes[chain.keys.indexOf(key)] === from ? 1 : -1
  }
  for (const { path } of doc.lines) {
    for (let i = 1; i + 1 < path.length; i++) {
      const a = segmentKey(path[i - 1], path[i])
      const b = segmentKey(path[i], path[i + 1])
      const [ca, cb] = [chainOf.get(a)!, chainOf.get(b)!]
      if (ca === cb) continue
      const vote = sense(a, path[i - 1]) * sense(b, path[i])
      votes[ca].set(cb, (votes[ca].get(cb) ?? 0) + vote)
      votes[cb].set(ca, (votes[cb].get(ca) ?? 0) + vote)
    }
  }
  const width = (i: number) => linesBySegment.get(chains[i].keys[0])!.length
  const flip = new Map<number, number>()
  const seeds = chains.map((_, i) => i).sort((a, b) => width(b) - width(a) || chains[b].keys.length - chains[a].keys.length)
  for (const seed of seeds) {
    if (flip.has(seed)) continue
    flip.set(seed, 1)
    const queue = [seed]
    while (queue.length) {
      // Widest first: where shared track meets shared track matters most.
      queue.sort((a, b) => width(b) - width(a))
      const i = queue.shift()!
      for (const [j, vote] of votes[i]) {
        if (flip.has(j)) continue
        flip.set(j, flip.get(i)! * (vote < 0 ? -1 : 1))
        queue.push(j)
      }
    }
  }
  chains.forEach((c, i) => {
    if (flip.get(i) === -1) {
      c.nodes.reverse()
      c.keys.reverse()
    }
  })
}

function arrange(doc: MapDoc, keys: string[], nodes: string[], lines: Line[]): { order: string[], anchor: string, fixed: boolean } {
  const ids = lines.map(l => l.id)
  for (let i = 0; i < keys.length; i++) {
    const saved = doc.trackOrders[keys[i]]
    if (!saved) continue
    // Saved left to right along the segment key's own direction.
    const order = saved.order.filter(id => ids.includes(id))
    if (!keys[i].startsWith(`${nodes[i]}|`)) order.reverse()
    order.push(...ids.filter(id => !order.includes(id)))
    return { order, anchor: ids.includes(saved.anchor) ? saved.anchor : order[0], fixed: true }
  }
  return { order: ids, anchor: ids[0], fixed: false }
}
