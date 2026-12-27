import { besideIn, joins as hostAt } from '../model/branches'
import { isRail, segmentKey, type MapDoc, type Point } from '../model/types'
import { closeGaps, MOST_MISSING, type Join } from './close-gaps'
import type { Corridor, Corridors } from './corridors'
import { cross, dist, dot, sub, unit } from './path'
import type { Strand, Wishes } from './untangle'

/** The grid line itself, which never moves. */
const GRID_LINE = 0
const EPS = 1e-6
const MOST_MOVES = 2000
const BIG = 4
// What it costs to be off, for each unit of distance: per unit of track, except for a step.
const COST = { alone: 1, anchor: 0.5, gap: 0.2, step: 500, bend: 20 }

/** `to` stays between `room` and `most` to the right of `from`. */
interface Room { from: number, to: number, room: number, most: number }
/** Wants `a` and `b` to be `apart` from each other. */
interface Wish { a: number, b: number, apart: number, weight: number }

/**
 * Sets how far lines sit from the grid. A line keeps its place along straight
 * track, so it doesn't step sideways when others join or leave: they get a gap
 * or cross it instead. A gap is never wider than one line, and closes at the
 * next bend. Hand-set anchors stay on
 * the grid.
 */
export function keepStraight(doc: MapDoc, { list, bySegment }: Corridors, strands: Strand[], wanted: Wishes | null, room: (a: string, b: string) => number) {
  const pieces = list.flatMap(c => straightPieces(doc, c)).map((piece, id) => ({ ...piece, id }))
  const pieceOf = new Map(pieces.flatMap(p => p.segments.map(i => [`${p.corridor.id} ${i}`, p.id] as const)))
  const joins = straightJoins(doc, bySegment, pieceOf)
  if (wanted) closeGaps(strands, pieces.map(p => ({ strand: p.corridor.id, length: p.length })), joins, wanted)

  const slots = new Map<string, number>()
  for (const p of pieces) for (const line of p.corridor.order) slots.set(`${p.id} ${line}`, slots.size + 1)
  const slot = (piece: number, line: string) => slots.get(`${piece} ${line}`)!
  // Slots that share a lane point at the same one.
  const lane = Array.from({ length: slots.size + 1 }, (_, i) => i)
  const laneOf = (i: number): number => lane[i] === i ? i : (lane[i] = laneOf(lane[i]))

  const rooms: Room[] = []
  for (const { id, corridor: { order } } of pieces) {
    for (let i = 1; i < order.length; i++) {
      const [a, b] = [order[i - 1], order[i]]
      rooms.push({ from: slot(id, a), to: slot(id, b), room: room(a, b), most: room(a, b) + MOST_MISSING * Math.max(room(a, a), room(b, b)) })
    }
  }
  const near = Array.from({ length: slots.size + 1 }, () => [] as { to: number, least: number }[])
  for (const { from, to, room, most } of rooms) {
    near[from].push({ to, least: room })
    near[to].push({ to: from, least: -most })
  }
  const members = lane.map(i => [i])
  // By lane: places that keep every room so far.
  let x = lane.map(() => 0)
  /** Moves lanes right until every room around `start` is kept; null if that would push `wall`. */
  const push = (start: number, to: number, wall: number): number[] | null => {
    const moved = [...x]
    moved[start] = to
    const queue = [start]
    for (const at of queue) {
      for (const m of members[at]) {
        for (const { to, least } of near[m]) {
          const other = laneOf(to)
          if (moved[other] >= moved[at] + least - EPS) continue
          if (other === wall) return null
          moved[other] = moved[at] + least
          queue.push(other)
        }
      }
    }
    return moved
  }
  for (let i = 1; i < x.length; i++) x = push(i, x[i], -1)!
  /** Puts two slots in one lane, if there's a way to keep every room. */
  const merge = (i: number, j: number): boolean => {
    const [a, b] = [laneOf(i), laneOf(j)]
    if (a === b) return true
    const [low, high] = x[a] < x[b] ? [a, b] : [b, a]
    // The higher one can only be pushed if the lower one has to stay to its left.
    const moved = push(low, x[high], high)
    if (!moved) return false
    x = moved
    const [kept, gone] = a < b ? [a, b] : [b, a]
    lane[gone] = kept
    members[kept].push(...members[gone])
    return true
  }

  for (const { id, corridor } of pieces) if (strands[corridor.id].fixed) merge(GRID_LINE, slot(id, corridor.anchor))
  const wishes: Wish[] = []
  for (const { a, b } of joins) {
    const [i, j] = [slot(a.piece, a.line), slot(b.piece, b.line)]
    if (!merge(i, j)) wishes.push({ a: i, b: j, apart: 0, weight: COST.step })
  }
  for (const { id, corridor: { order, anchor: first, id: corridor }, length } of pieces) {
    // A big bundle spreads out evenly to both sides of the grid.
    const anchor = strands[corridor].fixed || order.length < BIG ? first : order[order.length >> 1]
    wishes.push({ a: GRID_LINE, b: slot(id, anchor), apart: 0, weight: length * (order.length > 1 ? COST.anchor : COST.alone) })
    for (let i = 1; i < order.length; i++) {
      wishes.push({ a: slot(id, order[i - 1]), b: slot(id, order[i]), apart: room(order[i - 1], order[i]), weight: length * COST.gap })
    }
    if (pieces[id + 1]?.corridor.id === corridor) for (const line of order) wishes.push({ a: slot(id, line), b: slot(id + 1, line), apart: 0, weight: COST.bend })
  }

  const at = settle(x, laneOf, rooms, wishes)
  for (const { id, corridor, segments } of pieces) {
    for (const line of corridor.order) for (const i of segments) corridor.offsets[i][line] = at[laneOf(slot(id, line))]
  }
  const free = pieces.filter(({ id, corridor: { order } }) => order.length === 1 && members[laneOf(slot(id, order[0]))].length === 1)
  clearStations(doc, bySegment, new Set(free.flatMap(p => p.segments.map(i => p.corridor.offsets[i]))))
}

// How far a bend's curve reaches from its corner, about.
const CURVE = 45

/**
 * Beside others, a bend slides along the shared track, and can end up past the
 * next station there. If the track leading to it has no stations of its own, it
 * moves sideways to bring the bend back.
 */
function clearStations(doc: MapDoc, bySegment: Corridors['bySegment'], free: Set<Corridor['offsets'][number]>) {
  for (const { id: line, path } of doc.lines) {
    const at = (i: number) => doc.nodes[path[i]]
    const track = (i: number) => {
      const { corridor, index, forward } = bySegment.get(segmentKey(path[i - 1], path[i]))!
      return { offsets: corridor.offsets[index], sign: forward === (path[i - 1] < path[i]) ? 1 : -1, shared: corridor.order.length > 1 }
    }
    for (let from = 0, to = 0; to + 1 < path.length; from = to) {
      to = from + 1
      while (to + 1 < path.length && isStraight(at(to - 1), at(to), at(to + 1))) to++
      const run = Array.from({ length: to - from }, (_, i) => track(from + 1 + i))
      if (!run.every(t => free.has(t.offsets)) || path.slice(from + 1, to).some(id => doc.nodes[id].station)) continue
      const heading = unit(sub(at(to), at(from)))
      const ends = [{ corner: from, step: -1 }, { corner: to, step: 1 }].flatMap(({ corner, step }) => {
        if (!at(corner + step)) return []
        const { offsets, sign, shared } = track(Math.max(corner, corner + step))
        if (!shared) return []
        const away = unit(sub(at(corner + step), at(corner)))
        const turn = cross(heading, away)
        if (Math.abs(turn) < EPS) return []
        let room = 0
        for (let i = corner; ; i += step) {
          if (doc.nodes[path[i]].station) break
          if (!at(i + step) || (i !== corner && !isStraight(at(i - step), at(i), at(i + step)))) {
            room = Infinity
            break
          }
          room += dist(at(i), at(i + step))
        }
        // Where the corner stays level with its node, how far it slides from there, and where the curve ends before the station.
        const level = offsets[line] * sign * step * dot(heading, away)
        const clear = level + turn * Math.max(0, CURVE * Math.abs(turn) - room) * -1
        return [{ level, clear, slide: (offset: number) => (level - offset) / -turn, room }]
      })
      const trouble = (offset: number) => Math.max(0, ...ends.map(e => e.slide(offset) + CURVE - e.room))
      const now = run[0].offsets[line] * run[0].sign
      const best = ends.flatMap(e => [e.level, e.clear]).reduce((a, b) => trouble(b) < trouble(a) - EPS ? b : a, now)
      if (best !== now) for (const t of run) t.offsets[line] = best * t.sign
    }
  }
}

/** A corridor cut at its bends. */
function straightPieces(doc: MapDoc, corridor: Corridor): { corridor: Corridor, segments: number[], length: number }[] {
  const at = corridor.nodes.map(id => doc.nodes[id])
  const pieces: { corridor: Corridor, segments: number[], length: number }[] = []
  for (let i = 0; i + 1 < at.length; i++) {
    const length = dist(at[i], at[i + 1])
    if (i > 0 && isStraight(at[i - 1], at[i], at[i + 1])) {
      const piece = pieces[pieces.length - 1]
      piece.segments.push(i)
      piece.length += length
    } else pieces.push({ corridor, segments: [i], length })
  }
  return pieces
}

function isStraight(a: Point, b: Point, c: Point): boolean {
  const [d1, d2] = [sub(b, a), sub(c, b)]
  return Math.abs(cross(d1, d2)) < EPS && dot(d1, d2) > 0
}

/** Where a line, or its branch from its end on, runs straight from one piece into another, those on the longest straight track first. */
function straightJoins(doc: MapDoc, bySegment: Corridors['bySegment'], pieceOf: Map<string, number>): Join[] {
  const joins: (Join & { length: number, rail: boolean })[] = []
  const track = (from: string, to: string) => {
    const { corridor, index, forward } = bySegment.get(segmentKey(from, to))!
    return { piece: pieceOf.get(`${corridor.id} ${index}`)!, along: forward === (from < to) }
  }
  for (const { id: line, path, type } of doc.lines) {
    const at = (i: number) => doc.nodes[path[i]]
    const closed = path.length > 2 && path[0] === path[path.length - 1]
    let run: typeof joins = []
    let length = 0
    const finish = () => {
      for (const join of run) join.length = length
      joins.push(...run)
      run = []
      length = 0
    }
    const last = path.length - (closed ? 0 : 1)
    for (let i = 1; i <= last; i++) {
      const next = i === path.length - 1 ? 1 : i + 1
      if (i < path.length) length += dist(at(i - 1), at(i))
      if (i === last) break
      if (!isStraight(at(i - 1), at(i), at(next))) {
        finish()
        continue
      }
      const [a, b] = [track(path[i - 1], path[i]), track(path[next - 1], path[next])]
      if (a.piece !== b.piece && a.along === b.along) {
        run.push({ a: { piece: a.piece, line }, b: { piece: b.piece, line }, length: 0, rail: isRail(type) })
      }
    }
    finish()
  }
  for (const branch of doc.lines) {
    for (const [node, to] of [branch.path, branch.path.toReversed()]) {
      const host = hostAt(doc, branch, node)
      if (!host) continue
      // At a bend, the branch can carry on from either side of it.
      for (const from of besideIn(host.path, node)) {
        const [p, q, s] = [doc.nodes[from], doc.nodes[node], doc.nodes[to]]
        const [a, b] = [track(from, node), track(node, to)]
        if (!isStraight(p, q, s) || a.piece === b.piece || a.along !== b.along) continue
        joins.push({ a: { piece: a.piece, line: host.id }, b: { piece: b.piece, line: branch.id }, length: dist(p, q) + dist(q, s), rail: isRail(branch.type) })
      }
    }
  }
  return joins.sort((a, b) => Number(b.rail) - Number(a.rail) || b.length - a.length)
}

/** From places that keep every room, comes as close to the wishes as moving things one group at a time gets. */
function settle(from: number[], laneOf: (i: number) => number, rooms: Room[], wishes: Wish[]): number[] {
  const near = from.map(() => ({ before: [] as Room[], after: [] as Room[], wishes: [] as Wish[] }))
  for (const r of rooms) {
    const own = { ...r, from: laneOf(r.from), to: laneOf(r.to) }
    near[own.from].after.push(own)
    near[own.to].before.push(own)
  }
  for (const w of wishes) {
    const own = { ...w, a: laneOf(w.a), b: laneOf(w.b) }
    if (own.a === own.b) continue
    near[own.a].wishes.push(own)
    near[own.b].wishes.push(own)
  }
  const lanes = [...new Set(from.map((_, i) => laneOf(i)))]
  const x = from.map(at => at - from[GRID_LINE])

  /** Moves a lane and all it pushes along as far as that keeps helping. `whole` takes everything touching with it. */
  const move = (seed: number, way: 1 | -1, whole: boolean): boolean => {
    const group = new Set([seed])
    for (const i of group) {
      if (i === GRID_LINE) return false
      const { before, after } = near[i]
      for (const r of after) {
        const apart = x[r.to] - x[i]
        if (((whole || way > 0) && apart - r.room < EPS) || (way < 0 && r.most - apart < EPS)) group.add(r.to)
      }
      for (const r of before) {
        const apart = x[i] - x[r.from]
        if (((whole || way < 0) && apart - r.room < EPS) || (way > 0 && r.most - apart < EPS)) group.add(r.from)
      }
    }
    let slope = 0
    let far = Infinity
    for (const i of group) {
      for (const w of near[i].wishes) {
        const other = w.a === i ? w.b : w.a
        if (group.has(other)) continue
        // How far this end is past where it would like to be, in the direction of the move.
        const past = (x[i] - x[other] + (w.a === i ? w.apart : -w.apart)) * way
        slope += past < -EPS ? -w.weight : w.weight
        if (past < -EPS) far = Math.min(far, -past)
      }
      for (const r of near[i].after) if (!group.has(r.to)) far = Math.min(far, way > 0 ? x[r.to] - x[i] - r.room : r.most - x[r.to] + x[i])
      for (const r of near[i].before) if (!group.has(r.from)) far = Math.min(far, way > 0 ? r.most - x[i] + x[r.from] : x[i] - x[r.from] - r.room)
    }
    if (slope > -EPS || far === Infinity) return false
    for (const i of group) x[i] += far * way
    return true
  }
  let moves = 0
  for (let moved = true; moved && moves < MOST_MOVES;) {
    moved = false
    for (const seed of lanes) for (const way of [1, -1] as const) for (const whole of [false, true]) if (move(seed, way, whole)) moved = ++moves < MOST_MOVES
  }
  return x
}
