import type { Strand, Wishes } from './untangle'

/** A straight part of a strand. */
export interface Piece { strand: number, length: number }
/** A line running straight from one piece into another. */
export interface Join { a: { piece: number, line: string }, b: { piece: number, line: string } }

/** The most lines that may be missing between two neighbours. */
export const MOST_MISSING = 1
// In crossings: a sideways step, and a missing line beside the whole bundle or beside one square of track.
const STEP = 4
const MISSING = 0.6
const SQUARE = 50
const LONG = 1500
// Lengths are rounded to this, so small moves in the editor don't start a new search.
const ROUGHLY = 250
const SWEEPS = 4
// Lines looked at while trying orders. Counted, not timed, so a map comes out the same everywhere.
const MOST_WORK = 1.5e7

/**
 * Reorders lines so they stay straight with no wide gaps between them, even if
 * they cross a few more others for it. Orders that are already tight, or set by
 * hand, stay.
 */
export function closeGaps(strands: Strand[], pieces: Piece[], joins: Join[], wanted: Wishes) {
  const rough = pieces.map(p => ({ ...p, length: Math.max(1, Math.round(p.length / ROUGHLY)) * ROUGHLY }))
  const key = JSON.stringify([strands.map(s => [s.order, s.fixed]), rough, joins.map(j => [j.a, j.b]), wanted.wishes.map(w => [...w]), wanted.together.map(t => [...t])])
  if (last?.key !== key) {
    search(strands, rough, joins, wanted)
    last = { key, orders: strands.map(s => [...s.order]) }
  } else strands.forEach((s, i) => s.order.splice(0, Infinity, ...last!.orders[i]))
}

let last: { key: string, orders: string[][] } | null = null

function search(strands: Strand[], pieces: Piece[], joins: Join[], { wishes, together }: Wishes) {
  const lines = [...new Set(strands.flatMap(s => s.order))].sort()
  const n = lines.length
  const index = new Map(lines.map((id, i) => [id, i]))
  const orders = strands.map(s => s.order.map(id => index.get(id)!))

  // Runs, and which one each line of each piece belongs to. A run is one line on one stretch of straight track, however many pieces that takes.
  const parent: number[] = []
  const find = (i: number): number => parent[i] === i ? i : (parent[i] = find(parent[i]))
  const slotOf = pieces.map(({ strand }) => {
    const slots = new Int32Array(n).fill(-1)
    for (const line of orders[strand]) slots[line] = parent.push(parent.length) - 1
    return slots
  })
  for (const { a, b } of joins) {
    parent[find(slotOf[a.piece][index.get(a.line)!])] = find(slotOf[b.piece][index.get(b.line)!])
  }
  let count = 0
  const runAt = new Map<number, number>()
  const runOf = pieces.map(({ strand }, p) => {
    const own = new Int32Array(n).fill(-1)
    for (const line of orders[strand]) {
      const root = find(slotOf[p][line])
      if (!runAt.has(root)) runAt.set(root, count++)
      own[line] = runAt.get(root)!
    }
    return own
  })
  // A line on its own has no gaps, so only shared track counts.
  const shared = pieces.flatMap(({ strand }, p) => orders[strand].length > 1 ? [p] : [])
  const busy = [...new Set(shared.flatMap(p => orders[pieces[p].strand].map(line => runOf[p][line])))].sort((a, b) => a - b)
  const piecesOf = strands.map(() => [] as number[])
  pieces.forEach((p, i) => piecesOf[p.strand].push(i))
  const weights = pieces.map(p => MISSING * Math.min(1, p.length / LONG))

  const read = (key: string) => key.split(' ').map(id => index.get(id)!) as [number, number]
  // Strand, two lines, and how much the first wants to be on the left.
  const wants = wishes.flatMap((w, i) => [...w].flatMap(([key, want]) => want ? [[i, ...read(key), want]] : []))
  // Strand, two lines, the other strand, and whether that runs the same way.
  const pairs = together.flatMap((t, i) => [...t].flatMap(([key, list]) => list.filter(o => o.strand > i).map(o => [i, ...read(key), o.strand, o.sense])))
  const place = orders.map((order) => {
    const at = new Int32Array(n)
    order.forEach((line, i) => at[line] = i)
    return at
  })

  /** Counts the crossings in some of `wants` and `pairs`, run together. */
  const crossings = (own: Float64Array, both: Int32Array) => {
    let cost = 0
    for (let k = 0; k < own.length; k += 4) {
      const at = place[own[k]]
      if ((at[own[k + 2]] - at[own[k + 1]]) * own[k + 3] < 0) cost += Math.abs(own[k + 3])
    }
    for (let k = 0; k < both.length; k += 5) {
      const [at, there] = [place[both[k]], place[both[k + 3]]]
      if ((at[both[k + 2]] - at[both[k + 1]]) * (there[both[k + 2]] - there[both[k + 1]]) * both[k + 4] < 0) cost++
    }
    return cost
  }

  // Neighbouring runs, one entry for each pair, chained by the run on their left and on their right.
  const most = pieces.reduce((sum, p) => sum + orders[p.strand].length, 0)
  const [from, to, nextOf, beforeOf] = [new Int32Array(most), new Int32Array(most), new Int32Array(most), new Int32Array(most)]
  const weight = new Float64Array(most)
  const [firstNext, firstBefore, waiting, queue] = [new Int32Array(count), new Int32Array(count), new Int32Array(count), new Int32Array(count)]
  const lane = new Int32Array(count)
  /** Gives every run a lane, and says how bad the steps and gaps are. Gives up once that reaches `limit`. */
  const spread = (limit = Infinity) => {
    firstNext.fill(-1)
    firstBefore.fill(-1)
    waiting.fill(0)
    lane.fill(0)
    let edges = 0
    for (const p of shared) {
      const order = orders[pieces[p].strand]
      const own = runOf[p]
      for (let i = 1; i < order.length; i++) {
        const [a, b] = [own[order[i - 1]], own[order[i]]]
        let e = firstNext[a]
        while (e >= 0 && to[e] !== b) e = nextOf[e]
        if (e >= 0) {
          weight[e] += weights[p]
          continue
        }
        from[edges] = a
        to[edges] = b
        weight[edges] = weights[p]
        nextOf[edges] = firstNext[a]
        firstNext[a] = edges
        beforeOf[edges] = firstBefore[b]
        firstBefore[b] = edges
        waiting[b]++
        edges++
      }
    }
    let queued = 0
    for (const r of busy) if (!waiting[r]) queue[queued++] = r
    for (let q = 0; q < queued; q++) {
      for (let e = firstNext[queue[q]]; e >= 0; e = nextOf[e]) {
        lane[to[e]] = Math.max(lane[to[e]], lane[queue[q]] + 1)
        if (!--waiting[to[e]]) queue[queued++] = to[e]
      }
    }
    // Lines that swap sides somewhere on straight track never get their turn: one has to step.
    let cost = (busy.length - queued) * STEP
    if (cost >= limit) return cost
    for (let q = queued - 1; q >= 0; q--) {
      const r = queue[q]
      let [slack, right, left] = [Infinity, 0, 0]
      for (let e = firstNext[r]; e >= 0; e = nextOf[e]) {
        slack = Math.min(slack, lane[to[e]] - lane[r] - 1)
        right += weight[e]
      }
      for (let e = firstBefore[r]; e >= 0; e = beforeOf[e]) left += weight[e]
      if (slack > 0 && slack < Infinity && right > left) lane[r] += slack
    }
    for (let e = 0; e < edges; e++) {
      const missing = lane[to[e]] - lane[from[e]] - 1
      if (missing > 0) cost += Math.min(missing, MOST_MISSING) * weight[e]
      if (missing > MOST_MISSING) cost += STEP
    }
    return cost
  }

  if (spread() < MISSING * SQUARE / LONG) return

  /** Puts a line beside another in all of `set`, or level with it where the other isn't there. */
  const move = (line: number, beside: number, side: 0 | 1, set: number[], lanes: Int32Array) => {
    for (const i of set) {
      const order = orders[i]
      const from = place[i][line]
      let to = -1
      if (order.includes(beside)) to = place[i][beside] + side
      else {
        const level = piecesOf[i].map(p => levelOf[p][beside]).find(r => r >= 0)
        if (level === undefined) continue
        to = order.findIndex(l => lanes[runOf[piecesOf[i][0]][l]] >= lanes[level] + side)
        if (to < 0) to = order.length
      }
      if (to > from) to--
      if (to === from) continue
      order.splice(from, 1)
      order.splice(to, 0, line)
      for (let k = Math.min(from, to); k <= Math.max(from, to); k++) place[i][order[k]] = k
    }
  }

  // Pieces on the same straight track, and the run each line has somewhere along it.
  const track = pieces.map((_, i) => i)
  const trackOf = (i: number): number => track[i] === i ? i : (track[i] = trackOf(track[i]))
  for (const { a, b } of joins) track[trackOf(a.piece)] = trackOf(b.piece)
  const along = new Map<number, Int32Array>()
  pieces.forEach((_, p) => {
    const all = along.get(trackOf(p)) ?? new Int32Array(n).fill(-1)
    along.set(trackOf(p), all)
    for (let l = 0; l < n; l++) if (runOf[p][l] >= 0) all[l] = runOf[p][l]
  })
  const levelOf = pieces.map((_, p) => along.get(trackOf(p))!)

  // What to move a line in at once: all the shared track it runs along, or one straight part of that.
  const free = strands.map(s => !s.fixed && s.order.length > 1)
  const sets = lines.map((_, l) => {
    const byRun = new Map<number, Set<number>>()
    pieces.forEach(({ strand }, p) => {
      const run = runOf[p][l]
      if (run >= 0 && free[strand]) (byRun.get(run) ?? byRun.set(run, new Set()).get(run)!).add(strand)
    })
    const straight = [...byRun.values()].map(s => [...s])
    const all = [...new Set(straight.flat())]
    const [wanted, paired] = [wants, pairs].map(list => list.filter(([, a, b]) => a === l || b === l))
    return (straight.some(s => s.length === all.length) ? straight : [all, ...straight])
      // With what a move there can change: the others stay in the same order.
      .map(set => ({
        set,
        own: Float64Array.from(wanted.filter(([i]) => set.includes(i)).flat()),
        both: Int32Array.from(paired.filter(([i, , , j]) => set.includes(i) || set.includes(j)).flat())
      }))
  })

  let crossedAll = crossings(Float64Array.from(wants.flat()), Int32Array.from(pairs.flat()))
  let best = crossedAll + spread()
  let work = 0
  for (let sweep = 0; sweep < SWEEPS; sweep++) {
    let moved = false
    for (let line = 0; line < n; line++) {
      for (const { set, own, both } of sets[line]) {
        if (work > MOST_WORK) break
        const kept = set.map(i => [...orders[i]])
        const lanes = lane.slice()
        // What everything out of this move's reach costs is the same for all of them.
        const rest = crossedAll - crossings(own, both)
        const restore = (to: number[][]) => set.forEach((i, k) => {
          orders[i].splice(0, Infinity, ...to[k])
          to[k].forEach((l, at) => place[i][l] = at)
        })
        let found: number[][] | null = null
        const tried = new Set<string>()
        for (let beside = 0; beside < n; beside++) {
          if (beside === line) continue
          for (const side of [0, 1] as const) {
            move(line, beside, side, set, lanes)
            if (set.some((i, k) => orders[i].some((l, at) => l !== kept[k][at]))) {
              // Right of one line is often left of the next.
              const where = set.map(i => place[i][line]).join()
              if (tried.has(where)) {
                restore(kept)
                continue
              }
              tried.add(where)
              work += most
              const crossed = rest + crossings(own, both)
              const cost = crossed < best ? crossed + spread(best - crossed) : crossed
              if (cost < best - 1e-6) {
                best = cost
                crossedAll = crossed
                found = set.map(i => [...orders[i]])
              }
              restore(kept)
            }
          }
        }
        if (found) {
          restore(found)
          moved = true
          spread()
        } else lane.set(lanes)
      }
    }
    if (!moved) break
  }
  strands.forEach((s, i) => s.order.splice(0, Infinity, ...orders[i].map(l => lines[l])))
}
