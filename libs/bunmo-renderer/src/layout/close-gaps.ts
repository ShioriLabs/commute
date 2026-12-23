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

/** One line on one stretch of straight track, however many pieces that takes. */
interface Run { line: number, lane: number }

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

  // Runs, and which one each line of each piece belongs to.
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
  const runs: Run[] = []
  const runAt = new Map<number, number>()
  const runOf = pieces.map(({ strand }, p) => {
    const own = new Int32Array(n).fill(-1)
    for (const line of orders[strand]) {
      const root = find(slotOf[p][line])
      if (!runAt.has(root)) runAt.set(root, runs.push({ line, lane: 0 }) - 1)
      own[line] = runAt.get(root)!
    }
    return own
  })
  const piecesOf = strands.map(() => [] as number[])
  pieces.forEach((p, i) => piecesOf[p.strand].push(i))
  const weights = pieces.map(p => MISSING * Math.min(1, p.length / LONG))

  const read = (key: string) => key.split(' ').map(id => index.get(id)!) as [number, number]
  // Positive: the first of the pair wants to be on the left.
  const wants = wishes.map(w => Float64Array.from([...w].flatMap(([key, want]) => want ? [...read(key), want] : [])))
  const pairs = together.map((t, i) => Int32Array.from([...t].flatMap(([key, list]) => list.filter(o => o.strand > i).flatMap(o => [...read(key), o.strand, o.sense]))))
  const place = orders.map((order) => {
    const at = new Int32Array(n)
    order.forEach((line, i) => at[line] = i)
    return at
  })

  const crossings = () => {
    let cost = 0
    for (let i = 0; i < strands.length; i++) {
      const [at, own, shared] = [place[i], wants[i], pairs[i]]
      for (let k = 0; k < own.length; k += 3) if ((at[own[k + 1]] - at[own[k]]) * own[k + 2] < 0) cost += Math.abs(own[k + 2])
      for (let k = 0; k < shared.length; k += 4) {
        const there = place[shared[k + 2]]
        if ((at[shared[k + 1]] - at[shared[k]]) * (there[shared[k + 1]] - there[shared[k]]) * shared[k + 3] < 0) cost++
      }
    }
    return cost
  }

  // Neighbouring runs, one entry for each pair, chained by the run on their left and on their right.
  const count = runs.length
  const most = pieces.reduce((sum, p) => sum + orders[p.strand].length, 0)
  const [from, to, nextOf, beforeOf] = [new Int32Array(most), new Int32Array(most), new Int32Array(most), new Int32Array(most)]
  const weight = new Float64Array(most)
  const [firstNext, firstBefore, waiting, queue] = [new Int32Array(count), new Int32Array(count), new Int32Array(count), new Int32Array(count)]
  const known = new Map<number, number>()
  /** Gives every run a lane, and says how bad the steps and gaps are. */
  const spread = () => {
    known.clear()
    firstNext.fill(-1)
    firstBefore.fill(-1)
    waiting.fill(0)
    for (const run of runs) run.lane = 0
    let edges = 0
    for (let p = 0; p < pieces.length; p++) {
      const order = orders[pieces[p].strand]
      const own = runOf[p]
      for (let i = 1; i < order.length; i++) {
        const [a, b] = [own[order[i - 1]], own[order[i]]]
        const pair = a * count + b
        const e = known.get(pair)
        if (e !== undefined) {
          weight[e] += weights[p]
          continue
        }
        known.set(pair, edges)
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
    for (let r = 0; r < count; r++) if (!waiting[r]) queue[queued++] = r
    for (let q = 0; q < queued; q++) {
      const run = runs[queue[q]]
      for (let e = firstNext[queue[q]]; e >= 0; e = nextOf[e]) {
        runs[to[e]].lane = Math.max(runs[to[e]].lane, run.lane + 1)
        if (!--waiting[to[e]]) queue[queued++] = to[e]
      }
    }
    // Lines that swap sides somewhere on straight track never get their turn: one has to step.
    let cost = (count - queued) * STEP
    for (let q = queued - 1; q >= 0; q--) {
      const r = queue[q]
      let [slack, right, left] = [Infinity, 0, 0]
      for (let e = firstNext[r]; e >= 0; e = nextOf[e]) {
        slack = Math.min(slack, runs[to[e]].lane - runs[r].lane - 1)
        right += weight[e]
      }
      for (let e = firstBefore[r]; e >= 0; e = beforeOf[e]) left += weight[e]
      if (slack > 0 && slack < Infinity && right > left) runs[r].lane += slack
    }
    for (let e = 0; e < edges; e++) {
      const missing = runs[to[e]].lane - runs[from[e]].lane - 1
      if (missing > 0) cost += Math.min(missing, MOST_MISSING) * weight[e]
      if (missing > MOST_MISSING) cost += STEP
    }
    return cost
  }

  if (spread() < MISSING * SQUARE / LONG) return

  /** Puts a line beside another in all of `set`, or level with it where the other isn't there. */
  const move = (line: number, beside: number, side: 0 | 1, set: number[], lanes: Float64Array) => {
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
    return straight.some(s => s.length === all.length) ? straight : [all, ...straight]
  })

  let best = crossings() + spread()
  let work = 0
  for (let sweep = 0; sweep < SWEEPS; sweep++) {
    let moved = false
    for (let line = 0; line < n; line++) {
      for (const set of sets[line]) {
        if (work > MOST_WORK) break
        const kept = set.map(i => [...orders[i]])
        const lanes = Float64Array.from(runs, r => r.lane)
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
              const crossed = crossings()
              const cost = crossed < best ? crossed + spread() : crossed
              if (cost < best - 1e-6) {
                best = cost
                found = set.map(i => [...orders[i]])
              }
              restore(kept)
            }
          }
        }
        if (found) {
          restore(found)
          moved = true
        }
        spread()
      }
    }
    if (!moved) break
  }
  strands.forEach((s, i) => s.order.splice(0, Infinity, ...orders[i].map(l => lines[l])))
}
