import { familyOf, isClosed, joins, mainId, tieBranches } from './branches'
import { isLoop, isRail, newId, segmentKey, type LabelAlign, type LabelSide, type Line, type Link, type MapDoc, type NewLine, type Point, type SectionStyle, type Station, type TrackOrder } from './types'

const EPS = 1e-6

const same = (a: Point, b: Point) => Math.abs(a.x - b.x) < EPS && Math.abs(a.y - b.y) < EPS

export function isOctilinear(a: Point, b: Point): boolean {
  const dx = Math.abs(a.x - b.x)
  const dy = Math.abs(a.y - b.y)
  return dx < EPS || dy < EPS || Math.abs(dx - dy) < EPS
}

/** The bend that makes a to b run at 45/90 degrees, or null when it already does. */
export function bendBetween(a: Point, b: Point, diagonalFirst: boolean): Point | null {
  if (isOctilinear(a, b)) return null
  const m = Math.min(Math.abs(b.x - a.x), Math.abs(b.y - a.y))
  const sx = Math.sign(b.x - a.x) * m
  const sy = Math.sign(b.y - a.y) * m
  return diagonalFirst ? { x: a.x + sx, y: a.y + sy } : { x: b.x - sx, y: b.y - sy }
}

function between(p: Point, a: Point, b: Point): boolean {
  // Most points are nowhere near, and this is far quicker than measuring.
  if ((p.x < a.x - 1 && p.x < b.x - 1) || (p.x > a.x + 1 && p.x > b.x + 1) || (p.y < a.y - 1 && p.y < b.y - 1) || (p.y > a.y + 1 && p.y > b.y + 1)) return false
  const abx = b.x - a.x
  const aby = b.y - a.y
  const l2 = abx * abx + aby * aby
  const t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2
  if (t <= EPS || t >= 1 - EPS) return false
  return Math.hypot(a.x + abx * t - p.x, a.y + aby * t - p.y) < 1e-3
}

function clone(doc: MapDoc): MapDoc {
  return structuredClone(doc)
}

function readOrder(doc: MapDoc, from: string, to: string): TrackOrder | undefined {
  const saved = doc.trackOrders[segmentKey(from, to)]
  return saved && (from < to ? saved : { ...saved, order: saved.order.toReversed() })
}

function writeOrder(doc: MapDoc, from: string, to: string, value: TrackOrder) {
  doc.trackOrders[segmentKey(from, to)] = from < to ? value : { ...value, order: value.order.toReversed() }
}

/** Gives new track what is known about the track it replaces: its order and the line's own style. */
function carry(doc: MapDoc, line: Line, from: [string, string], to: [string, string]) {
  if (to[0] === to[1]) return
  const order = readOrder(doc, ...from)
  if (order && !readOrder(doc, ...to)) writeOrder(doc, ...to, order)
  const style = line.sections[segmentKey(...from)]
  if (style) line.sections[segmentKey(...to)] ??= style
}

/** A line's path without some of its nodes. */
function pathWithout(doc: MapDoc, line: Line, gone: Set<string>): string[] {
  const path: string[] = []
  let skipped: [string, string][] = []
  line.path.forEach((id, i) => {
    if (i > 0) skipped.push([line.path[i - 1], id])
    if (gone.has(id)) return
    const last = path[path.length - 1]
    if (last !== undefined && skipped.length > 1) for (const from of skipped) carry(doc, line, from, [last, id])
    skipped = []
    path.push(id)
  })
  return path
}

function nodeAt(doc: MapDoc, p: Point): string {
  for (const node of Object.values(doc.nodes)) if (same(node, p)) return node.id
  const id = newId('n')
  doc.nodes[id] = { id, x: p.x, y: p.y }
  return id
}

/**
 * Restores what the layout relies on, after any edit: one node per position,
 * only 45/90 degree segments, a node wherever lines on the same track meet, and
 * no leftovers. Mutates its argument.
 */
function normalize(doc: MapDoc): MapDoc {
  // One node per position; a station wins over a bend.
  const renamed = new Map<string, string>()
  const byPosition = new Map<string, string>()
  for (const node of Object.values(doc.nodes).sort((a, b) => Number(!!b.station) - Number(!!a.station))) {
    const key = `${node.x.toFixed(3)},${node.y.toFixed(3)}`
    const kept = byPosition.get(key)
    if (kept) renamed.set(node.id, kept)
    else byPosition.set(key, node.id)
  }
  if (renamed.size) {
    const to = (id: string) => renamed.get(id) ?? id
    for (const line of doc.lines) {
      for (let i = 1; i < line.path.length; i++) {
        const pair: [string, string] = [line.path[i - 1], line.path[i]]
        carry(doc, line, pair, [to(pair[0]), to(pair[1])])
      }
      line.path = line.path.map(to)
      line.numbers = Object.fromEntries(Object.entries(line.numbers).map(([id, n]) => [to(id), n]))
      line.badgesAt = Object.fromEntries(Object.entries(line.badgesAt).map(([id, codes]) => [to(id), codes]))
      if (line.badgeSpots) line.badgeSpots = Object.fromEntries(Object.entries(line.badgeSpots).map(([id, spots]) => [to(id), spots]))
      line.besideAt = Object.fromEntries(Object.entries(line.besideAt).map(([id, codes]) => [to(id), codes]))
      line.skips = line.skips.map(to)
      line.oneWay = Object.fromEntries(Object.entries(line.oneWay).map(([id, way]) => [to(id), way]))
    }
    for (const link of doc.links) {
      link.a = to(link.a)
      link.b = to(link.b)
    }
    for (const [id, kept] of renamed) {
      const [from, into] = [doc.nodes[id].station, doc.nodes[kept].station]
      if (from?.ref && into) into.ref ??= from.ref
      delete doc.nodes[id]
    }
  }

  const tidy = (path: string[]) => path.filter((id, i) => i === 0 || id !== path[i - 1])

  // Bend anything off-angle. Lines sharing the segment must get the same bend.
  const bends = new Map<string, string>()
  for (const line of doc.lines) {
    const path = [line.path[0]]
    for (let i = 1; i < line.path.length; i++) {
      const [a, b] = [line.path[i - 1], line.path[i]]
      if (!isOctilinear(doc.nodes[a], doc.nodes[b])) {
        const key = segmentKey(a, b)
        let bend = bends.get(key)
        if (!bend) {
          const before = i > 1 ? doc.nodes[line.path[i - 2]] : null
          bend = nodeAt(doc, bendBetween(doc.nodes[a], doc.nodes[b], startsDiagonal(before, doc.nodes[a], doc.nodes[b]))!)
          bends.set(key, bend)
        }
        path.push(bend)
        carry(doc, line, [a, b], [a, bend])
        carry(doc, line, [a, b], [bend, b])
      }
      path.push(b)
    }
    line.path = tidy(path)
  }

  weld(doc)
  for (const line of doc.lines) line.path = unfold(line.path)
  // Before branches are tied, or one could end up on a line that's about to go.
  doc.lines = doc.lines.filter(l => l.path.length > 1)
  tieBranches(doc)
  doc.lines = doc.lines.filter(l => l.path.length > 1)
  prune(doc)

  const used = new Set(doc.lines.flatMap(l => l.path))
  for (const [id, node] of Object.entries(doc.nodes)) if (!used.has(id) && !node.station) delete doc.nodes[id]
  const seen = new Set<string>()
  doc.links = doc.links.filter((l) => {
    const key = segmentKey(l.a, l.b)
    const ok = l.a !== l.b && doc.nodes[l.a]?.station && doc.nodes[l.b]?.station && !seen.has(key)
    seen.add(key)
    return ok
  })
  const segments = new Set<string>()
  for (const line of doc.lines) {
    const stationHere = (id: string) => !!doc.nodes[id]?.station && line.path.includes(id)
    line.numbers = Object.fromEntries(Object.entries(line.numbers).filter(([id, n]) => stationHere(id) && n !== ''))
    line.badgesAt = Object.fromEntries(Object.entries(line.badgesAt).filter(([id, codes]) => stationHere(id) && codes.trim()))
    if (line.badgeSpots) {
      line.badgeSpots = Object.fromEntries(Object.entries(line.badgeSpots).filter(([id]) => line.path.includes(id)))
      if (!Object.keys(line.badgeSpots).length) delete line.badgeSpots
    }
    line.besideAt = Object.fromEntries(Object.entries(line.besideAt).filter(([id, codes]) => stationHere(id) && codes.trim()))
    line.skips = [...new Set(line.skips.filter(stationHere))]
    line.oneWay = Object.fromEntries(Object.entries(line.oneWay).filter(([id]) => stationHere(id)))
    const own = new Set(line.path.slice(1).map((id, i) => segmentKey(line.path[i], id)))
    line.sections = Object.fromEntries(Object.entries(line.sections).filter(([key]) => own.has(key)))
    for (let i = 1; i < line.path.length; i++) segments.add(segmentKey(line.path[i - 1], line.path[i]))
  }
  for (const key of Object.keys(doc.trackOrders)) if (!segments.has(key)) delete doc.trackOrders[key]
  return doc
}

/** Prefer leaving in the direction the line already runs. */
export function startsDiagonal(before: Point | null, a: Point, b: Point): boolean {
  if (!before) return false
  const dx = Math.sign(a.x - before.x)
  const dy = Math.sign(a.y - before.y)
  return dx !== 0 && dy !== 0 && dx === Math.sign(b.x - a.x) && dy === Math.sign(b.y - a.y)
}

function weld(doc: MapDoc) {
  const nodes = Object.values(doc.nodes).sort((m, n) => m.x - n.x)
  /** Where nodes at `x` or further right start. */
  const startAt = (x: number) => {
    let [low, high] = [0, nodes.length]
    while (low < high) {
      const middle = (low + high) >> 1
      if (nodes[middle].x < x) low = middle + 1
      else high = middle
    }
    return low
  }
  const splits = new Map<string, string[]>()
  for (const line of doc.lines) {
    const path = [line.path[0]]
    for (let i = 1; i < line.path.length; i++) {
      const [from, to] = [line.path[i - 1], line.path[i]]
      const key = segmentKey(from, to)
      let inside = splits.get(key)
      if (!inside) {
        const [a, b] = key.split('|').map(id => doc.nodes[id])
        inside = nodes.slice(startAt(Math.min(a.x, b.x) - 1), startAt(Math.max(a.x, b.x) + 1))
          .filter(n => n.id !== a.id && n.id !== b.id && between(n, a, b))
          .sort((m, n) => Math.hypot(m.x - a.x, m.y - a.y) - Math.hypot(n.x - a.x, n.y - a.y))
          .map(n => n.id)
        splits.set(key, inside)
      }
      if (inside.length) {
        const all = [from, ...(from < to ? inside : inside.toReversed()), to]
        for (let j = 1; j < all.length; j++) carry(doc, line, [from, to], [all[j - 1], all[j]])
      }
      path.push(...(from < to ? inside : inside.toReversed()), to)
    }
    line.path = path
  }
}

/**
 * Takes out track a line runs back over, left by a node dragged past its neighbours: there, back and
 * there again is just there, and so is an end that turns back. Real reversals go on somewhere else.
 * A loop that runs on over its own beginning stops where it closes.
 */
function unfold(path: string[]): string[] {
  for (let turn = 1; turn < path.length - 1; turn++) {
    let back = 0
    while (turn - back > 0 && turn + back < path.length - 1 && path[turn - back - 1] === path[turn + back + 1]) back++
    if (!back) continue
    if (turn + back === path.length - 1) return unfold(path.slice(0, turn + 1))
    if (turn - back === 0) return unfold(path.slice(turn))
    for (let k = back; k > 0; k--) {
      const there = path.slice(turn - k, turn + 1)
      if (there.every((id, i) => id === path[turn + k + i])) return unfold([...path.slice(0, turn), ...path.slice(turn + 2 * k)])
    }
  }
  for (let k = Math.floor((path.length - 1) / 2); k > 0; k--) {
    const end = path.length - 1 - k
    if (path.slice(end).every((id, i) => id === path[i])) return path.slice(0, end + 1)
  }
  return path
}

/** Drops plain nodes that every line runs straight through. */
function prune(doc: MapDoc) {
  const keep = new Set<string>()
  const around = new Map<string, [string, string]>()
  for (const { path, sections } of doc.lines) {
    keep.add(path[0])
    keep.add(path[path.length - 1])
    for (let i = 1; i < path.length - 1; i++) {
      const [a, n, b] = [doc.nodes[path[i - 1]], doc.nodes[path[i]], doc.nodes[path[i + 1]]]
      const changes = sections[segmentKey(a.id, n.id)] !== sections[segmentKey(n.id, b.id)]
      if (n.station || changes || a === b || !between(n, a, b)) keep.add(n.id)
      else around.set(n.id, [a.id, b.id])
    }
  }
  const gone = new Set([...around.keys()].filter(id => !keep.has(id)))
  if (gone.size) for (const line of doc.lines) line.path = pathWithout(doc, line, gone)
}

export function normalized(doc: MapDoc): MapDoc {
  return normalize(clone(doc))
}

export interface DraftPoint extends Point {
  station?: boolean
  /** A bend added to keep the angle, not a click. */
  auto?: boolean
}

/** Stations a drawn path runs over, which it will stop at. */
export function stationsAlong(doc: MapDoc, points: Point[]): string[] {
  return Object.values(doc.nodes)
    .filter(n => n.station && points.some((p, i) => same(n, p) || (i > 0 && between(n, points[i - 1], p))))
    .map(n => n.id)
}

/** Draws a new line, or extends one from whichever end the draft starts at. */
export function drawLine(doc: MapDoc, line: NewLine, points: DraftPoint[]): MapDoc {
  const next = clone(doc)
  const path = points.map((p) => {
    const id = nodeAt(next, p)
    if (p.station) next.nodes[id].station ??= newStation(next)
    return id
  }).filter((id, i, all) => i === 0 || id !== all[i - 1])
  const existing = next.lines.find(l => l.id === line.id)
  if (!existing) {
    const { id, code, name, color, type, badges, branchOf } = line
    next.lines.push({ id, code, name, color, type, badges, badgesAt: {}, path, numbers: {}, skips: [], sections: {}, oneWay: {}, beside: !isRail(type), besideText: '', besideAt: {}, ...branchOf && { branchOf } })
  } else if (existing.path[existing.path.length - 1] === path[0]) existing.path.push(...path.slice(1))
  else if (existing.path[0] === path[0]) existing.path.unshift(...path.slice(1).reverse())
  return normalize(next)
}

function newStation(doc: MapDoc): Station {
  const names = new Set(Object.values(doc.nodes).map(n => n.station?.name))
  let i = names.size
  if (i < 1) i = 1
  while (names.has(`Station ${i}`)) i++
  return { name: `Station ${i}`, label: 'e', pinned: false }
}

/** On a line it joins that line; anywhere else it waits for one. */
export function addStation(doc: MapDoc, p: Point): { doc: MapDoc, id: string } {
  const next = clone(doc)
  const id = nodeAt(next, p)
  next.nodes[id].station ??= newStation(next)
  return { doc: normalize(next), id }
}

/** Moves a node, sliding neighbouring bends so the lines keep their angles where they can. */
export function moveNode(doc: MapDoc, id: string, to: Point): MapDoc {
  const next = clone(doc)
  const from = { x: next.nodes[id].x, y: next.nodes[id].y }
  next.nodes[id].x = to.x
  next.nodes[id].y = to.y
  const tried = new Set<string>()
  for (const line of next.lines) {
    line.path.forEach((n, i) => {
      if (n !== id) return
      for (const step of [-1, 1]) {
        const bend = line.path[i + step]
        const beyond = line.path[i + 2 * step]
        if (!bend || !beyond || beyond === id || tried.has(bend) || next.nodes[bend].station) continue
        tried.add(bend)
        const shared = next.lines.every(l => l.path.every((m, j) => m !== bend
          || (j > 0 && j < l.path.length - 1 && [l.path[j - 1], l.path[j + 1]].sort().join() === [id, beyond].sort().join())))
        if (!shared) continue
        const slid = meet(next.nodes[beyond], next.nodes[bend], from, to)
        if (slid) Object.assign(next.nodes[bend], slid)
        else {
          for (const l of next.lines) l.path = pathWithout(next, l, new Set([bend]))
        }
      }
    })
  }
  return normalize(next)
}

/**
 * Pulls one line off the track it shares, by one of its nodes. The run it's on moves along up to the
 * next turns, and the other lines keep the old track with its stations.
 */
export function detachLine(doc: MapDoc, lineId: string, id: string, to: Point): MapDoc {
  const next = clone(doc)
  const line = next.lines.find(l => l.id === lineId)
  if (!line?.path.includes(id)) return doc
  const others = next.lines.filter(l => l !== line)
  const from = next.nodes[id]
  if (same(from, to)) return doc

  const taken = new Set(others.flatMap(l => l.path.slice(1).map((n, i) => segmentKey(l.path[i], n))))
  const shared = (a: string, b: string) => taken.has(segmentKey(a, b))
  // Lines that end on this one. They follow where it's pulled, and hold it everywhere else.
  const ending = (node: string) => others.filter(l => joins(next, l, node) === line)

  // A closed line has no ends, so its path goes round.
  const closed = isClosed(line)
  const ring = closed ? line.path.slice(0, -1) : line.path
  const at = (i: number): string | undefined => closed ? ring[(i + ring.length) % ring.length] : ring[i]
  // By place on the path: what goes there instead, or nothing.
  const changed = new Map<number, string | null>()
  const put = (i: number, node: string | null) => changed.set((i + ring.length) % ring.length, node)
  const pulled = nodeAt(next, to)
  for (const [middle, node] of ring.entries()) {
    if (node !== id) continue
    put(middle, pulled)
    for (const step of [-1, 1]) {
      let i = middle + step
      for (let passed = 0; passed < ring.length; passed++, i += step) {
        const [before, here, after] = [at(i - step), at(i), at(i + step)]
        if (!before || !here || !after || here === id || after === id || ending(here).length) break
        if (!between(next.nodes[here], next.nodes[before], next.nodes[after])) break
        // Its own stations stay on it, and so does the last one it shares.
        if (next.nodes[here].station && !(shared(before, here) && shared(here, after))) break
        put(i, null)
      }
      const [turn, beyond] = [at(i), at(i + step)]
      if (!turn || !beyond || turn === id || beyond === id || next.nodes[turn].station || ending(turn).length) continue
      const slid = meet(next.nodes[beyond], next.nodes[turn], from, to)
      put(i, slid && nodeAt(next, slid))
    }
  }

  for (const other of ending(id)) {
    const last = other.path.length - 1
    if (other.path[0] === id) other.path[0] = pulled
    if (other.path[last] === id) other.path[last] = pulled
  }
  const path: string[] = []
  let left: [string, string][] = []
  const old = line.path
  for (const [i, node] of old.entries()) {
    if (i > 0) left.push([old[i - 1], node])
    const place = i % ring.length
    const now = changed.has(place) ? changed.get(place)! : node
    if (!now) continue
    const last = path[path.length - 1]
    if (last === now) continue
    // New track keeps the line's own style, but not the order it had beside others.
    if (last) for (const [a, b] of left) {
      const style = line.sections[segmentKey(a, b)]
      if (style) line.sections[segmentKey(last, now)] ??= style
    }
    left = []
    path.push(now)
  }
  if (closed && path[0] !== path[path.length - 1]) path.push(path[0])
  line.path = path
  return normalize(next)
}

/** Where beyond→bend, extended, meets the old bend→node direction drawn through the node's new place. */
function meet(beyond: Point, bend: Point, from: Point, to: Point): Point | null {
  const d = { x: bend.x - beyond.x, y: bend.y - beyond.y }
  const e = { x: from.x - bend.x, y: from.y - bend.y }
  const det = d.x * e.y - d.y * e.x
  if (Math.abs(det) < EPS) return null
  const wx = to.x - beyond.x
  const wy = to.y - beyond.y
  const t = (wx * e.y - wy * e.x) / det
  const u = (d.x * wy - d.y * wx) / det
  return t > EPS && u > EPS ? { x: beyond.x + d.x * t, y: beyond.y + d.y * t } : null
}

/** Removes a station, or straightens out a bend. At the end of a line, shortens it. */
export function deleteNode(doc: MapDoc, id: string): MapDoc {
  const next = clone(doc)
  const wasStation = !!next.nodes[id].station
  delete next.nodes[id].station
  for (const line of next.lines) {
    const ends = line.path[0] === id || line.path[line.path.length - 1] === id
    // A branch still starts here, on the line that runs through.
    if (wasStation && (!ends || joins(next, line, id))) continue
    if (isLoop(line.path) && line.path[0] === id) {
      const [last, first] = [line.path[line.path.length - 2], line.path[1]]
      carry(next, line, [last, id], [last, first])
      line.path = [...line.path.slice(1, -1), first]
    } else line.path = pathWithout(next, line, new Set([id]))
  }
  next.lines = next.lines.filter(l => l.path.length > 1)
  return normalize(next)
}

export function deleteLine(doc: MapDoc, id: string): MapDoc {
  const next = clone(doc)
  next.lines = next.lines.filter(l => l.id !== id)
  return normalize(next)
}

const stopsAt = (line: Line, node: string) => line.path.includes(node) && !line.skips.includes(node)

/** Stations on a line where no other line stops. */
export function ownStations(doc: MapDoc, id: string): string[] {
  const line = doc.lines.find(l => l.id === id)
  return [...new Set(line?.path)].filter(n => doc.nodes[n].station && !doc.lines.some(l => l.id !== id && stopsAt(l, n)))
}

export function deleteLineAndStations(doc: MapDoc, id: string): MapDoc {
  const next = clone(doc)
  for (const node of ownStations(doc, id)) delete next.nodes[node].station
  next.lines = next.lines.filter(l => l.id !== id)
  return normalize(next)
}

/** The next stop after a station, or the one before it at the end of the line. Follows `along` if it stops there. */
export function nextStation(doc: MapDoc, id: string, along?: string): { id: string, line: string } | null {
  const lines = doc.lines.filter(l => stopsAt(l, id))
  const line = lines.find(l => l.id === along) ?? lines[0]
  if (!line) return null
  const loop = isLoop(line.path)
  const stops = (loop ? line.path.slice(1) : line.path).filter(n => doc.nodes[n].station && stopsAt(line, n))
  const i = stops.indexOf(id)
  const next = stops[i + 1] ?? (loop ? stops[0] : stops[i - 1])
  return next && next !== id ? { id: next, line: line.id } : null
}

export function updateLine(doc: MapDoc, id: string, change: Partial<Pick<Line, 'code' | 'name' | 'color' | 'type' | 'badges' | 'beside' | 'besideText'>>): MapDoc {
  const line = doc.lines.find(l => l.id === id)
  if (!line) return doc
  const { code = line.code, color = line.color, type = line.type } = change
  return {
    ...doc,
    lines: doc.lines.map((l) => {
      if (mainId(l) !== mainId(line)) return l
      const next = l.id === id ? { ...l, ...change } : { ...l, code, color, type }
      // Express track and one-way stops are only drawn for buses.
      if (isRail(next.type) && !isRail(l.type)) {
        next.sections = Object.fromEntries(Object.entries(l.sections).filter(([, style]) => style !== 'express'))
        next.oneWay = {}
      }
      return next
    })
  }
}

/** Drops the hand-set order along `nodes`, so the lines sort themselves again. */
export function clearTrackOrder(doc: MapDoc, nodes: string[]): MapDoc {
  const trackOrders = { ...doc.trackOrders }
  for (let i = 1; i < nodes.length; i++) delete trackOrders[segmentKey(nodes[i - 1], nodes[i])]
  return { ...doc, trackOrders }
}

/** `by` is +1 to draw above the next line, -1 to draw below the previous. */
export function restackLine(doc: MapDoc, id: string, by: 1 | -1): MapDoc {
  const i = doc.lines.findIndex(l => l.id === id)
  // Branches are drawn with their line, so they don't count.
  let j = i + by
  while (doc.lines[j]?.branchOf) j += by
  if (i < 0 || !doc.lines[j]) return doc
  const lines = [...doc.lines]
  ;[lines[i], lines[j]] = [lines[j], lines[i]]
  return { ...doc, lines }
}

/** Makes a line a branch of another, or with null a line of its own. Its own branches come along. */
export function setBranch(doc: MapDoc, id: string, of: string | null): MapDoc {
  const next = clone(doc)
  const [line, main] = [id, of].map(l => next.lines.find(m => m.id === l))
  if (!line || (of && (!main || mainId(main) === id))) return doc
  if (main) {
    for (const l of familyOf(next, line)) if (l === line || !line.branchOf) l.branchOf = mainId(main)
    const { code, color, type } = main
    return normalize(updateLine(next, id, { code, color, type }))
  }
  delete line.branchOf
  return normalize(next)
}

/** The lines this one could be a branch of. Tries only the lines involved, because trying `setBranch` on a big map is slow. */
export function branchHosts(doc: MapDoc, line: Line): Line[] {
  const own = line.branchOf ? [line] : familyOf(doc, line)
  return doc.lines.filter((host) => {
    if (host.branchOf || host.id === line.id) return false
    const lines = doc.lines
      .filter(l => own.includes(l) || mainId(l) === host.id)
      .map(l => own.includes(l) ? { ...l, branchOf: host.id } : { ...l })
    tieBranches({ ...doc, lines })
    return lines.some(l => l.id === line.id && l.branchOf === host.id && l.path.length > 1)
  })
}

export function updateStation(doc: MapDoc, id: string, change: { name?: string, label?: LabelSide, align?: LabelAlign | null, numberAbove?: boolean, ref?: string, closed?: boolean, planned?: boolean }): MapDoc {
  const node = doc.nodes[id]
  if (!node?.station) return doc
  const { closed = node.station.closed, planned = node.station.planned, align = node.station.align, numberAbove, ...rest } = change
  const station: Station = { ...node.station, ...rest, pinned: node.station.pinned || change.label !== undefined || change.align !== undefined || change.numberAbove !== undefined }
  if (!station.ref) delete station.ref
  if (align) station.align = align
  else delete station.align
  if (numberAbove) station.numberAbove = true
  else if (numberAbove === false) delete station.numberAbove
  if (change.label !== undefined) delete station.nudge
  if (closed) station.closed = true
  else delete station.closed
  if (planned) station.planned = true
  else delete station.planned
  return { ...doc, nodes: { ...doc.nodes, [id]: { ...node, station } } }
}

/** Lets labels find their own side again. */
export function unpinLabels(doc: MapDoc, ids = Object.keys(doc.nodes)): MapDoc {
  const nodes = { ...doc.nodes }
  for (const id of ids) {
    const { station } = nodes[id]
    if (station?.pinned) nodes[id] = { ...nodes[id], station: { ...station, pinned: false } }
  }
  return { ...doc, nodes }
}

export function setNumber(doc: MapDoc, lineId: string, node: string, value: string): MapDoc {
  return { ...doc, lines: doc.lines.map(l => l.id === lineId ? { ...l, numbers: { ...l.numbers, [node]: value } } : l) }
}

/** `codes` are separated by spaces. */
export const setBadgesAt = (doc: MapDoc, lineId: string, node: string, codes: string) => setText(doc, lineId, 'badgesAt', node, codes)

/** Changes what's written beside a line's track from a station on. */
export const setBesideAt = (doc: MapDoc, lineId: string, node: string, text: string) => setText(doc, lineId, 'besideAt', node, text)

function setText(doc: MapDoc, lineId: string, field: 'badgesAt' | 'besideAt', node: string, text: string): MapDoc {
  return {
    ...doc,
    lines: doc.lines.map((l) => {
      if (l.id !== lineId) return l
      const next = { ...l[field], [node]: text }
      if (!text.trim()) delete next[node]
      return { ...l, [field]: next }
    })
  }
}

export function setSkips(doc: MapDoc, lineId: string, node: string, skip: boolean): MapDoc {
  return {
    ...doc,
    lines: doc.lines.map(l => l.id === lineId
      ? { ...l, skips: skip ? [...l.skips.filter(n => n !== node), node] : l.skips.filter(n => n !== node) }
      : l)
  }
}

/** The part of a line between the stops around a segment, as node ids along its path. */
export function stretchAround(doc: MapDoc, line: Line, segment: [string, string]): string[] {
  const { path } = line
  const at = path.findIndex((id, i) => i > 0 && segmentKey(path[i - 1], id) === segmentKey(...segment))
  if (at < 0) return []
  const stops = (id: string) => !!doc.nodes[id].station && !line.skips.includes(id)
  const [first, last] = [0, path.length - 1]
  let [from, to] = [at - 1, at]
  while (from > first && !stops(path[from])) from--
  while (to < last && !stops(path[to])) to++
  return path.slice(from, to + 1)
}

/** `nodes` follow the line's path; null makes the track ordinary again. */
export function setSection(doc: MapDoc, lineId: string, nodes: string[], style: SectionStyle | null): MapDoc {
  const next = clone(doc)
  const line = next.lines.find(l => l.id === lineId)
  if (!line) return doc
  for (let i = 1; i < nodes.length; i++) {
    const key = segmentKey(nodes[i - 1], nodes[i])
    if (style) line.sections[key] = style
    else delete line.sections[key]
  }
  return normalize(next)
}

export function setOneWay(doc: MapDoc, lineId: string, node: string, way: 'forward' | 'back' | null): MapDoc {
  return {
    ...doc,
    lines: doc.lines.map((l) => {
      if (l.id !== lineId) return l
      const oneWay = { ...l.oneWay }
      if (way) oneWay[node] = way
      else delete oneWay[node]
      return { ...l, oneWay }
    })
  }
}

/** Numbers a line's stations from 1, in order, or from the other end. */
export function numberStations(doc: MapDoc, lineId: string, reverse = false): MapDoc {
  const line = doc.lines.find(l => l.id === lineId)
  if (!line) return doc
  const stations = [...new Set(line.path)].filter(id => doc.nodes[id].station && !line.skips.includes(id) && !joins(doc, line, id))
  if (reverse) stations.reverse()
  const numbers = Object.fromEntries(stations.map((id, i) =>
    [id, isRail(line.type) ? String(i + 1).padStart(2, '0') : String(i + 1)]))
  return { ...doc, lines: doc.lines.map(l => l.id === lineId ? { ...l, numbers } : l) }
}

export function addLink(doc: MapDoc, a: string, b: string): MapDoc {
  if (a === b || doc.links.some(l => segmentKey(l.a, l.b) === segmentKey(a, b))) return doc
  const link: Link = { id: newId('k'), a, b }
  return { ...doc, links: [...doc.links, link] }
}

export function deleteLink(doc: MapDoc, id: string): MapDoc {
  return { ...doc, links: doc.links.filter(l => l.id !== id) }
}

/** `nodes` and `order` follow the same direction: left to right when facing along `nodes`. */
export function setTrackOrder(doc: MapDoc, nodes: string[], value: TrackOrder): MapDoc {
  const next = { ...doc, trackOrders: { ...doc.trackOrders } }
  for (let i = 1; i < nodes.length; i++) writeOrder(next, nodes[i - 1], nodes[i], value)
  return next
}
