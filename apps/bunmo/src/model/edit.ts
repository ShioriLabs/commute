import { isLoop, LABEL_SIDES, newId, segmentKey, type LabelSide, type Line, type Link, type MapDoc, type Point, type Station, type TrackOrder } from './types'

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
      line.path = line.path.map(to)
      line.numbers = Object.fromEntries(Object.entries(line.numbers).map(([id, n]) => [to(id), n]))
      line.skips = line.skips.map(to)
    }
    for (const link of doc.links) {
      link.a = to(link.a)
      link.b = to(link.b)
    }
    for (const id of renamed.keys()) delete doc.nodes[id]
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
      }
      path.push(b)
    }
    line.path = tidy(path)
  }

  weld(doc)
  prune(doc)

  doc.lines = doc.lines.filter(l => l.path.length > 1)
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
    line.skips = [...new Set(line.skips.filter(stationHere))]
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
  const nodes = Object.values(doc.nodes)
  const splits = new Map<string, string[]>()
  for (const line of doc.lines) {
    const path = [line.path[0]]
    for (let i = 1; i < line.path.length; i++) {
      const [from, to] = [line.path[i - 1], line.path[i]]
      const key = segmentKey(from, to)
      let inside = splits.get(key)
      if (!inside) {
        const [a, b] = key.split('|').map(id => doc.nodes[id])
        inside = nodes
          .filter(n => n.id !== a.id && n.id !== b.id && between(n, a, b))
          .sort((m, n) => Math.hypot(m.x - a.x, m.y - a.y) - Math.hypot(n.x - a.x, n.y - a.y))
          .map(n => n.id)
        splits.set(key, inside)
        const saved = readOrder(doc, a.id, b.id)
        if (saved && inside.length) {
          const all = [a.id, ...inside, b.id]
          for (let j = 1; j < all.length; j++) writeOrder(doc, all[j - 1], all[j], saved)
        }
      }
      path.push(...(from < to ? inside : inside.toReversed()), to)
    }
    line.path = path
  }
}

/** Drops plain nodes that every line runs straight through. */
function prune(doc: MapDoc) {
  const keep = new Set<string>()
  const around = new Map<string, [string, string]>()
  for (const { path } of doc.lines) {
    keep.add(path[0])
    keep.add(path[path.length - 1])
    for (let i = 1; i < path.length - 1; i++) {
      const [a, n, b] = [doc.nodes[path[i - 1]], doc.nodes[path[i]], doc.nodes[path[i + 1]]]
      if (n.station || a === b || !between(n, a, b)) keep.add(n.id)
      else around.set(n.id, [a.id, b.id])
    }
  }
  const dropped = [...around.keys()].filter(id => !keep.has(id))
  if (!dropped.length) return
  const gone = new Set(dropped)
  for (const line of doc.lines) {
    const path = [line.path[0]]
    let saved: TrackOrder | undefined
    for (let i = 1; i < line.path.length; i++) {
      saved ??= readOrder(doc, line.path[i - 1], line.path[i])
      if (gone.has(line.path[i])) continue
      if (saved) writeOrder(doc, path[path.length - 1], line.path[i], saved)
      saved = undefined
      path.push(line.path[i])
    }
    line.path = path
  }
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

const onLines = (doc: MapDoc) => new Set(doc.lines.flatMap(l => l.path))

/** Moves the labels of stations that just got their first track off that track. */
function clearLabels(before: MapDoc, doc: MapDoc): MapDoc {
  const had = onLines(before)
  for (const id of onLines(doc)) {
    const { station } = doc.nodes[id]
    if (!station || (before.nodes[id]?.station && had.has(id))) continue
    const tracks = trackSides(doc, id)
    const cost = (side: LabelSide) => {
      const corner = side.length === 2
      return tracks.reduce((sum, t) => {
        const apart = Math.abs(LABEL_SIDES.indexOf(side) - t)
        const steps = Math.min(apart, 8 - apart)
        return sum + (steps === 0 ? 4 : steps === 1 ? (corner ? 1 : 2) : 0)
      }, 0)
    }
    if (cost(station.label) === 0) continue
    const sides: LabelSide[] = ['e', 'n', 's', 'w', 'ne', 'se', 'sw', 'nw']
    station.label = sides.reduce((best, side) => cost(side) < cost(best) ? side : best)
  }
  return doc
}

/** Which of the eight sides have track, as LABEL_SIDES indexes. Past a terminus counts, for its badge. */
function trackSides(doc: MapDoc, id: string): number[] {
  const at = doc.nodes[id]
  const sides = new Set<number>()
  for (const { path } of doc.lines) {
    path.forEach((n, i) => {
      if (n !== id) return
      const around = [path[i - 1], path[i + 1]].filter(Boolean).map((o) => {
        const { x, y } = doc.nodes[o]
        return (Math.round(Math.atan2(x - at.x, at.y - y) / (Math.PI / 4)) + 8) % 8
      })
      for (const side of around) sides.add(side)
      if (around.length === 1 && !isLoop(path)) sides.add((around[0] + 4) % 8)
    })
  }
  return [...sides]
}

/** Draws a new line, or extends one from whichever end the draft starts at. */
export function drawLine(doc: MapDoc, line: Omit<Line, 'path' | 'numbers' | 'skips'>, points: DraftPoint[]): MapDoc {
  const next = clone(doc)
  const path = points.map((p) => {
    const id = nodeAt(next, p)
    if (p.station) next.nodes[id].station ??= newStation(next)
    return id
  }).filter((id, i, all) => i === 0 || id !== all[i - 1])
  const existing = next.lines.find(l => l.id === line.id)
  if (!existing) next.lines.push({ ...line, path, numbers: {}, skips: [] })
  else if (existing.path[existing.path.length - 1] === path[0]) existing.path.push(...path.slice(1))
  else if (existing.path[0] === path[0]) existing.path.unshift(...path.slice(1).reverse())
  return clearLabels(doc, normalize(next))
}

function newStation(doc: MapDoc): Station {
  const names = new Set(Object.values(doc.nodes).map(n => n.station?.name))
  let i = names.size
  if (i < 1) i = 1
  while (names.has(`Station ${i}`)) i++
  return { name: `Station ${i}`, label: 'e' }
}

/** On a line it joins that line; anywhere else it waits for one. */
export function addStation(doc: MapDoc, p: Point): { doc: MapDoc, id: string } {
  const next = clone(doc)
  const id = nodeAt(next, p)
  next.nodes[id].station ??= newStation(next)
  return { doc: clearLabels(doc, normalize(next)), id }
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
          for (const l of next.lines) l.path = l.path.filter(m => m !== bend)
        }
      }
    })
  }
  return clearLabels(doc, normalize(next))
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
    if (wasStation && !ends) continue
    if (isLoop(line.path) && line.path[0] === id) line.path = [...line.path.slice(1, -1), line.path[1]]
    else line.path = line.path.filter(n => n !== id)
  }
  next.lines = next.lines.filter(l => l.path.length > 1)
  return normalize(next)
}

export function deleteLine(doc: MapDoc, id: string): MapDoc {
  const next = clone(doc)
  next.lines = next.lines.filter(l => l.id !== id)
  return normalize(next)
}

export function updateLine(doc: MapDoc, id: string, change: Partial<Pick<Line, 'code' | 'name' | 'color' | 'type' | 'badges'>>): MapDoc {
  return { ...doc, lines: doc.lines.map(l => l.id === id ? { ...l, ...change } : l) }
}

/** `by` is +1 to draw above the next line, -1 to draw below the previous. */
export function restackLine(doc: MapDoc, id: string, by: 1 | -1): MapDoc {
  const i = doc.lines.findIndex(l => l.id === id)
  if (i < 0 || !doc.lines[i + by]) return doc
  const lines = [...doc.lines]
  ;[lines[i], lines[i + by]] = [lines[i + by], lines[i]]
  return { ...doc, lines }
}

export function updateStation(doc: MapDoc, id: string, change: { name?: string, label?: LabelSide }): MapDoc {
  const node = doc.nodes[id]
  if (!node?.station) return doc
  return { ...doc, nodes: { ...doc.nodes, [id]: { ...node, station: { ...node.station, ...change } } } }
}

export function setNumber(doc: MapDoc, lineId: string, node: string, value: string): MapDoc {
  return { ...doc, lines: doc.lines.map(l => l.id === lineId ? { ...l, numbers: { ...l.numbers, [node]: value } } : l) }
}

export function setSkips(doc: MapDoc, lineId: string, node: string, skip: boolean): MapDoc {
  return {
    ...doc,
    lines: doc.lines.map(l => l.id === lineId
      ? { ...l, skips: skip ? [...l.skips.filter(n => n !== node), node] : l.skips.filter(n => n !== node) }
      : l)
  }
}

/** Numbers a line's stations from 1, in order, or from the other end. */
export function numberStations(doc: MapDoc, lineId: string, reverse = false): MapDoc {
  const line = doc.lines.find(l => l.id === lineId)
  if (!line) return doc
  const stations = [...new Set(line.path)].filter(id => doc.nodes[id].station && !line.skips.includes(id))
  if (reverse) stations.reverse()
  const numbers = Object.fromEntries(stations.map((id, i) =>
    [id, line.type === 'rail' ? String(i + 1).padStart(2, '0') : String(i + 1)]))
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
