import { LABEL_SIDES, type LabelAlign, type LabelSide, type MapDoc, type Point, type Station } from '../model/types'
import { addTrack, layoutMap, placeBadges } from '../scene/geometry'
import { HALO } from '../scene/style'
import { labelRows, layoutLabel } from './labels'
import { createObstacles, type Rect } from './obstacles'
import { cross, dist, dot, right, sub, unit } from './path'

/** How much each side is liked when nothing is in the way. */
const TASTE: Record<LabelSide, number> = { 'e': 0, 'n': 1, 's': 1.4, 'w': 0.3, 'ne': 2.5, 'se': 2.6, 'nw': 3.2, 'sw': 3.3, 'slant-n': 3.6, 'slant-s': 4 }
/** A label only moves for a side at least this much better. */
const SETTLED = 2.5
/** For each neighbour along a line whose name sits on another side. */
const ODD_ONE_OUT = 2
/** Matching the neighbours is never worth writing over a track. */
const MOST_ODD = 4
/** Stations at most this far apart on straight track switch sides as a row. */
const ROW_GAP = 260
const NAME = 40
// Badges slide out of the way of names, so they hardly count.
const BADGE = 2
/** From here a name is on something, and neighbours may move to make room. */
const CROWDED = 9
const MOST_PUSHED = 2
/** Rows that may step aside for another row, counting single names as rows. */
const MOST_ROWS = 4
/** How much better a row's move has to be, for each of its names. */
const ROW_GAIN = 0.4
const PASSES = 10
const ROUNDS = 3
/** For lining a name up with an edge, and for giving its number a row. More than SETTLED, so it's undone once there's room. */
const VARIED = 3

/** A side, then `:left`, `:center` or `:right` when lined up, then `:above` for a number on its own row. */
type Place = LabelSide | `${LabelSide}:${string}`

const placeOf = ({ label, align, numberAbove }: Pick<Station, 'label' | 'align' | 'numberAbove'>): Place =>
  align || numberAbove ? `${label}:${[align, numberAbove && 'above'].filter(Boolean).join(':')}` : label

const sideOf = (place: Place) => place.split(':')[0] as LabelSide

/** The station with its name put there. */
function placed(station: Station, place: Place): Station {
  const [label, ...extra] = place.split(':')
  const align = extra.find(e => e !== 'above') as LabelAlign | undefined
  const moved: Station = { ...station, label: label as LabelSide }
  delete moved.align
  delete moved.numberAbove
  return { ...moved, ...align && { align }, ...extra.includes('above') && { numberAbove: true } }
}

const ALIGNED = (['n', 's'] as const).flatMap(label => (['left', 'right'] as const).map(align => placeOf({ label, align })))
const NUMBERED = [...LABEL_SIDES, ...ALIGNED].map((place): Place => `${place}:above`)

/**
 * Moves every label that isn't pinned to its clearest side. Labels that are
 * already fine stay, so names don't jump about while drawing.
 */
export function placeLabels(doc: MapDoc): MapDoc {
  const free = Object.values(doc.nodes).filter(n => n.station && !n.station.pinned)
  if (!free.length) return doc
  const geometry = layoutMap(doc)
  const obstacles = createObstacles()
  addTrack(obstacles, geometry, doc)
  for (const b of placeBadges(doc, geometry, createObstacles())) {
    obstacles.rect({ at: b.at, along: { x: 1, y: 0 }, width: b.w, height: b.h }, `badge:${b.line.id}`, BADGE)
  }

  const names = createObstacles()
  const chosen = new Map<string, Place>()
  // Halos need room from other names. Over a track's white edge they don't show.
  const padded = (r: Rect): Rect => ({ ...r, width: r.width + HALO, height: r.height + HALO })
  const rectFor = (id: string, place: Place) => {
    const layout = layoutLabel(placed(doc.nodes[id].station!, place), geometry.byNode.get(id) ?? [], geometry.spots.get(id)![0].at, geometry.passing.get(id))
    return layout?.rect ?? null
  }
  for (const { id, station } of Object.values(doc.nodes)) {
    if (!station) continue
    const place = placeOf(station)
    chosen.set(id, place)
    const rect = rectFor(id, place)
    if (rect) names.rect(padded(rect), id, NAME)
  }

  const neighbours = new Map<string, Set<string>>()
  for (const line of doc.lines) {
    const stops = line.path.filter(id => doc.nodes[id].station && !line.skips.includes(id))
    for (let i = 1; i < stops.length; i++) {
      const [a, b] = [stops[i - 1], stops[i]]
      if (a === b) continue
      for (const [p, q] of [[a, b], [b, a]]) (neighbours.get(p) ?? neighbours.set(p, new Set()).get(p)!).add(q)
    }
  }

  interface Option { place: Place, side: LabelSide, rect: Rect, fixed: number }
  const options = new Map<string, Option | null>()
  /** A place's shape and its cost against everything but other names. */
  const option = (id: string, place: Place): Option | null => {
    const key = `${id} ${place}`
    let found = options.get(key)
    if (found === undefined) {
      const rect = rectFor(id, place)
      const side = sideOf(place)
      found = rect && { place, side, rect: padded(rect), fixed: TASTE[side] + VARIED * (place.split(':').length - 1) + obstacles.cost(rect, new Set([`station:${id}`])) }
      options.set(key, found)
    }
    return found
  }
  /**
   * What `ids` cost together on these sides. Gives up once it can't be under
   * `limit`. Names in `ignored` count as gone.
   */
  const total = (ids: string[], list: Option[], limit: number, ignored = ids) => {
    const group = new Set(ignored)
    let sum = list.reduce((fixed, o) => fixed + o.fixed, 0)
    for (let i = 0; i < list.length && sum < limit; i++) {
      const o = list[i]
      sum += names.cost(o.rect, group)
      let odd = 0
      for (const n of neighbours.get(ids[i]) ?? []) {
        const at = ids.indexOf(n)
        const side = at >= 0 ? list[at].side : chosen.has(n) && sideOf(chosen.get(n)!)
        if (side !== o.side) odd += ODD_ONE_OUT
      }
      sum += Math.min(odd, MOST_ODD)
      // Names further along the row than this can't reach.
      for (let k = i + 1; k < Math.min(list.length, i + 6); k++) if (overlap(o.rect, list[k].rect)) sum += NAME * 2
    }
    return sum
  }
  const apply = (ids: string[], sides: Option[]) => sides.forEach(({ place, rect }, i) => {
    chosen.set(ids[i], place)
    names.remove(ids[i])
    names.rect(rect, ids[i], NAME)
  })
  /** Tries each side for all of `ids` at once; true when they moved. */
  const settle = (ids: string[]): boolean => {
    const now = ids.map(id => option(id, chosen.get(id)!)!)
    const before = total(ids, now, Infinity)
    if (before < SETTLED * ids.length) return false
    let best = { cost: before - SETTLED, sides: null as Option[] | null }
    for (const side of LABEL_SIDES) {
      const sides = ids.map(id => option(id, side)!)
      const c = total(ids, sides, best.cost)
      if (c < best.cost) best = { cost: c, sides }
    }
    if (best.sides) apply(ids, best.sides)
    return best.sides !== null
  }
  const least = new Map<string, number>()
  /** What a name costs at the very least. */
  const floor = (id: string) => {
    let found = least.get(id)
    if (found === undefined) least.set(id, found = Math.min(...LABEL_SIDES.map(side => option(id, side)!.fixed)))
    return found
  }
  /** Moves a crowded name to a side its neighbours are in, when they have somewhere to go. */
  const push = (id: string): boolean => {
    const here = option(id, chosen.get(id)!)!
    const now = total([id], [here], Infinity)
    if (now < CROWDED) return false
    let best = { gain: SETTLED, ids: [] as string[], sides: [] as Option[] }
    for (const side of LABEL_SIDES) {
      const wanted = option(id, side)!
      if (side === here.side || wanted.fixed > now - SETTLED) continue
      const ids = [id, ...names.owners(wanted.rect).filter(n => n !== id)]
      if (ids.length < 2 || ids.length > MOST_PUSHED + 1 || !ids.every(n => canMove.has(n))) continue
      const before = total(ids, ids.map(n => option(n, chosen.get(n)!)!), Infinity)
      const limit = before - best.gain
      if (wanted.fixed + ids.slice(1).reduce((sum, n) => sum + floor(n), 0) >= limit) continue
      let sides = [wanted]
      for (let i = 1; i < ids.length && sides.length === i; i++) {
        let found = { cost: limit, sides }
        for (const s of LABEL_SIDES) {
          const next = option(ids[i], s)!
          if (sides.reduce((sum, o) => sum + o.fixed, next.fixed) >= found.cost || sides.some(o => overlap(o.rect, next.rect))) continue
          const tried = [...sides, next]
          const cost = total(ids.slice(0, i + 1), tried, found.cost, ids)
          if (cost < found.cost) found = { cost, sides: tried }
        }
        sides = found.sides
      }
      if (sides.length < ids.length) continue
      const gain = before - total(ids, sides, Infinity)
      if (gain > best.gain) best = { gain, ids, sides }
    }
    if (best.ids.length) apply(best.ids, best.sides)
    return best.ids.length > 0
  }

  /** Lines a crowded name up with an edge, or gives its number a row, when that clears it. */
  const vary = (id: string): boolean => {
    const now = total([id], [option(id, chosen.get(id)!)!], Infinity)
    if (now < CROWDED) return false
    let best = { cost: now - SETTLED, to: null as Option | null }
    for (const place of [...ALIGNED, ...oneNumber(id) ? NUMBERED : []]) {
      const to = option(id, place)!
      if (names.cost(to.rect, new Set([id])) > 0) continue
      const cost = total([id], [to], best.cost)
      if (cost < best.cost) best = { cost, to }
    }
    if (best.to) apply([id], [best.to])
    return best.to !== null
  }
  const oneNumber = (id: string) => {
    const rows = (place: Place) => labelRows(placed(doc.nodes[id].station!, place), geometry.byNode.get(id) ?? []).length
    return rows('e') !== rows('e:above')
  }

  const movable = free.map(n => n.id).filter(id => option(id, chosen.get(id)!))
  const canMove = new Set(movable)
  const rows = rowsOf(doc, canMove)
  const rowOf = new Map<string, string[]>()
  for (const row of rows) for (const id of row) if (!rowOf.has(id)) rowOf.set(id, row)
  /** What names cost where they are now. Two of them on top of each other count for both. */
  const standing = (ids: string[]) => {
    let sum = 0
    for (const id of ids) {
      const o = option(id, chosen.get(id)!)!
      sum += o.fixed + names.cost(o.rect, new Set([id]))
      let odd = 0
      for (const n of neighbours.get(id) ?? []) if (sideOf(chosen.get(n)!) !== o.side) odd += ODD_ONE_OUT
      sum += Math.min(odd, MOST_ODD)
    }
    return sum
  }
  /**
   * The rows with names where `row` would go, or null when something can't move.
   * With `shove` they move to that side as well, which can push further rows.
   */
  const inTheWay = (row: string[], side: LabelSide, shove: boolean): string[][] | null => {
    const others: string[][] = []
    const touched = new Set(row)
    const queue = [row]
    for (const moving of queue) {
      for (const n of moving.flatMap(id => names.owners(option(id, side)!.rect))) {
        if (touched.has(n)) continue
        if (!canMove.has(n) || others.length === MOST_ROWS) return null
        const other = (rowOf.get(n) ?? [n]).filter(id => !touched.has(id))
        other.forEach(id => touched.add(id))
        others.push(other)
        if (shove) queue.push(other)
      }
    }
    return others
  }
  /** Puts a whole row on one side, and has the rows in its way pick another. */
  const pushRow = (row: string[]): boolean => {
    const now = standing(row)
    if (now < SETTLED + ROW_GAIN * row.length) return false
    let best = { gain: Math.max(SETTLED, ROW_GAIN * row.length), ids: [] as string[], sides: [] as Option[] }
    /** Tries a move for real, notes it when it's the best so far, and puts everything back. */
    const consider = (row: string[], wanted: Option[], others: string[][], settleOthers: (others: string[][]) => void) => {
      const all = [...row, ...others.flat()]
      const start = all.map(id => option(id, chosen.get(id)!)!)
      const before = standing(all)
      if (wanted.reduce((sum, o) => sum + o.fixed, 0) + others.flat().reduce((sum, id) => sum + floor(id), 0) >= before - best.gain) return
      apply(row, wanted)
      settleOthers(others)
      const gain = before - standing(all)
      if (gain > best.gain) best = { gain, ids: all, sides: all.map(id => option(id, chosen.get(id)!)!) }
      apply(all, start)
    }
    for (const side of LABEL_SIDES) {
      const wanted = row.map(id => option(id, side)!)
      const own = wanted.reduce((sum, o) => sum + o.fixed, 0)
      // Only worth asking others when the row itself comes out ahead.
      if (own >= now - best.gain) continue
      const direct = inTheWay(row, side, false)
      if (!direct) continue
      consider(row, wanted, direct, (others) => {
        for (const other of others) {
          let least = { cost: standing(other), sides: other.map(id => option(id, chosen.get(id)!)!) }
          for (const s of LABEL_SIDES) {
            const sides = other.map(id => option(id, s)!)
            if (sides.reduce((sum, o) => sum + o.fixed, 0) >= least.cost) continue
            apply(other, sides)
            const cost = standing(other)
            if (cost < least.cost) least = { cost, sides }
          }
          apply(other, least.sides)
        }
      })
      const shoved = direct.length ? inTheWay(row, side, true) : null
      if (shoved) consider(row, wanted, shoved, others => others.forEach(other => apply(other, other.map(id => option(id, side)!))))
    }
    apply(best.ids, best.sides)
    return best.ids.length > 0
  }
  /** Repeats a step until it moves nothing; true when it moved something. */
  const repeat = (step: () => boolean): boolean => {
    const seen = new Map<string, number>()
    let pass = 0
    while (pass < PASSES && step()) {
      pass++
      const state = movable.map(id => chosen.get(id)).join()
      const before = seen.get(state)
      // Names going round in circles end up where the last whole turn leaves them.
      if (before !== undefined) pass = PASSES - (PASSES - pass) % (pass - before)
      seen.set(state, pass)
    }
    return pass > 0
  }
  const each = (list: string[], move: (id: string) => boolean) => list.filter(move).length > 0
  const settleAll = () => [...rows, ...movable.map(id => [id])].filter(settle).length > 0
    || rows.filter(pushRow).length > 0
    || each(movable, push)
  // Varied names free up room, so the others get another look.
  for (let round = 0; round < ROUNDS; round++) {
    repeat(settleAll)
    if (!repeat(() => each(movable, vary))) break
  }

  const changed = free.filter(n => chosen.get(n.id) !== placeOf(n.station!))
  if (!changed.length) return doc
  const nodes = { ...doc.nodes }
  for (const n of changed) nodes[n.id] = { ...n, station: placed(n.station!, chosen.get(n.id)!) }
  return { ...doc, nodes }
}

/** The lines stopping at each station, as one string. */
function calls(doc: MapDoc): Map<string, string> {
  const found = new Map<string, string>()
  for (const line of doc.lines) for (const id of new Set(line.path)) if (doc.nodes[id].station && !line.skips.includes(id)) found.set(id, `${found.get(id) ?? ''} ${line.id}`)
  return found
}

/** Runs of close stations on straight track, all with the same lines. */
function rowsOf(doc: MapDoc, movable: Set<string>): string[][] {
  const rows: string[][] = []
  const seen = new Set<string>()
  const lines = calls(doc)
  for (const line of doc.lines) {
    const stops = line.path.filter(id => doc.nodes[id].station && !line.skips.includes(id))
    let row: string[] = []
    const close = () => {
      const key = [...row].sort().join()
      if (row.length > 2 && !seen.has(key)) rows.push(row)
      seen.add(key)
      row = []
    }
    for (const id of new Set(stops)) {
      if (!movable.has(id)) {
        close()
        continue
      }
      if (row.length && lines.get(row[0]) !== lines.get(id)) close()
      const [a, b, c] = [...row.slice(-2), id].map(n => doc.nodes[n])
      const [p, q] = c ? [b, c] : [a, b]
      if (q && (dist(p, q) > ROW_GAP || (c && Math.abs(cross(unit(sub(b, a)), unit(sub(c, b)))) > 1e-6))) close()
      row.push(id)
    }
    close()
  }
  return rows
}

/** Whether two rectangles overlap, whatever their angles. */
function overlap(a: Rect, b: Rect): boolean {
  const between = sub(b.at, a.at)
  const reach = (r: Rect, axis: Point) => (Math.abs(dot(r.along, axis)) * r.width + Math.abs(cross(r.along, axis)) * r.height) / 2
  return [a.along, right(a.along), b.along, right(b.along)].every(axis => Math.abs(dot(between, axis)) < reach(a, axis) + reach(b, axis))
}
