import type { MapDoc } from '../model/types'
import { cross, dot, sub, unit } from './path'

/** A run of track, with its lines left to right when facing along `nodes`. */
export interface Strand {
  nodes: string[]
  keys: string[]
  order: string[]
  /** Set by hand, so it stays. */
  fixed: boolean
}

/** node#segment to the segments lines carry on into, and which lines do. */
export type Passes = Map<string, Map<string, Set<string>>>

/** Which way round pairs of lines want to be, for each strand. The keys are two line ids. */
export interface Wishes {
  /** Positive: the first of the pair wants to be on the left. */
  wishes: Map<string, number>[]
  /** Pairs that carry on together into another strand; -1 when that one runs the other way. */
  together: Map<string, { strand: number, sense: 1 | -1 }[]>[]
}

const CROSSING = 1
// Turning across a line that ends right there.
const BRUSH = 0.4
const SWEEPS = 8

/** Orders the lines on shared track so they cross each other as little as possible. */
export function untangle(doc: MapDoc, strands: Strand[], passes: Passes): Wishes | null {
  const strandOf = new Map<string, number>()
  strands.forEach((s, i) => s.keys.forEach(k => strandOf.set(k, i)))
  const shared = strands.map((_, i) => i).filter(i => strands[i].order.length > 1)
  if (shared.every(i => strands[i].fixed)) return null

  const wishes: Wishes['wishes'] = strands.map(() => new Map())
  const together: Wishes['together'] = strands.map(() => new Map())
  const pair = (a: string, b: string) => a < b ? { key: `${a} ${b}`, sign: 1 } : { key: `${b} ${a}`, sign: -1 }

  for (const i of shared) {
    const { nodes, keys, order } = strands[i]
    for (const end of ['tail', 'head'] as const) {
      const tail = end === 'tail'
      const node = nodes[tail ? nodes.length - 1 : 0]
      const from = nodes[tail ? nodes.length - 2 : 1]
      const key = keys[tail ? keys.length - 1 : 0]
      const heading = unit(sub(doc.nodes[node], doc.nodes[from]))
      const exits = new Map<string, string[]>()
      for (const [next, lines] of passes.get(`${node}#${key}`) ?? []) {
        for (const line of lines) exits.set(line, [...exits.get(line) ?? [], next])
      }
      /** How far right a line turns; null when it ends here. */
      const turn = (line: string) => {
        const next = exits.get(line)?.[0]
        if (!next) return null
        const [a, b] = next.split('|')
        const d = unit(sub(doc.nodes[a === node ? b : a], doc.nodes[node]))
        return Math.atan2(cross(heading, d), dot(heading, d))
      }
      for (let p = 0; p < order.length; p++) {
        for (let q = p + 1; q < order.length; q++) {
          const [a, b] = [order[p], order[q]]
          // A line that forks here has no one way to go.
          if ((exits.get(a)?.length ?? 0) > 1 || (exits.get(b)?.length ?? 0) > 1) continue
          const { key: id, sign } = pair(a, b)
          const [ea, eb] = [exits.get(a)?.[0], exits.get(b)?.[0]]
          if (ea && ea === eb) {
            const j = strandOf.get(ea)!
            if (j === i) continue
            const startsHere = strands[j].nodes[0] === node && strands[j].keys[0] === ea
            const list = together[i].get(id) ?? []
            list.push({ strand: j, sense: startsHere === tail ? 1 : -1 })
            together[i].set(id, list)
            continue
          }
          const [ta, tb] = [turn(a), turn(b)]
          let left = 0
          if (ta !== null && tb !== null) left = Math.abs(ta - tb) < 1e-6 ? 0 : ta < tb ? CROSSING : -CROSSING
          else if (ta !== null) left = -Math.sign(Math.abs(ta) < 1e-6 ? 0 : ta) * BRUSH
          else if (tb !== null) left = Math.sign(Math.abs(tb) < 1e-6 ? 0 : tb) * BRUSH
          wishes[i].set(id, (wishes[i].get(id) ?? 0) + left * sign * (tail ? 1 : -1))
        }
      }
    }
  }

  // Which side each pair keeps for as long as it runs together: + when the first is left.
  const sides = strands.map(() => new Map<string, number>())
  for (const i of shared) {
    const { order } = strands[i]
    for (let p = 0; p < order.length; p++) {
      for (let q = p + 1; q < order.length; q++) {
        const { key, sign } = pair(order[p], order[q])
        if (sides[i].has(key)) continue
        const run = new Map([[i, 1]])
        let total = 0
        let drawn = 0
        for (const [s, sense] of run) {
          total += sense * (wishes[s].get(key) ?? 0)
          if (strands[s].fixed && !drawn) {
            const [first, second] = key.split(' ')
            drawn = sense * Math.sign(strands[s].order.indexOf(second) - strands[s].order.indexOf(first))
          }
          for (const t of together[s].get(key) ?? []) if (!run.has(t.strand)) run.set(t.strand, sense * t.sense)
        }
        const side = drawn || Math.sign(Math.abs(total) < 1e-6 ? 0 : total) || sign
        for (const [s, sense] of run) sides[s].set(key, side * sense)
      }
    }
  }

  const arrange = (i: number, cost: (left: string, right: string) => number) => {
    const { order } = strands[i]
    let moved = false
    for (let again = true, n = 0; again && n < order.length * 2; n++) {
      again = false
      for (const line of [...order]) {
        const at = order.indexOf(line)
        let [best, bestAt, sum] = [-1e-6, at, 0]
        // Slides the line one place at a time, adding up what each swap changes.
        for (const step of [-1, 1]) {
          sum = 0
          for (let k = at + step; k >= 0 && k < order.length; k += step) {
            sum += step < 0 ? cost(line, order[k]) - cost(order[k], line) : cost(order[k], line) - cost(line, order[k])
            if (sum < best) [best, bestAt] = [sum, k]
          }
        }
        if (bestAt === at) continue
        order.splice(at, 1)
        order.splice(bestAt, 0, line)
        again = moved = true
      }
    }
    return moved
  }

  const free = shared.filter(i => !strands[i].fixed).sort((a, b) => strands[b].order.length - strands[a].order.length)
  for (const i of free) {
    arrange(i, (a, b) => {
      const { key, sign } = pair(a, b)
      return sides[i].get(key)! * sign > 0 ? 0 : 1
    })
  }
  // Pairs can disagree among themselves; count real crossings to settle those.
  for (let sweep = 0; sweep < SWEEPS; sweep++) {
    let moved = false
    for (const i of free) {
      const moves = arrange(i, (a, b) => {
        const { key, sign } = pair(a, b)
        let cost = Math.max(0, -(wishes[i].get(key) ?? 0) * sign)
        for (const { strand, sense } of together[i].get(key) ?? []) {
          const there = strands[strand].order
          if (Math.sign(there.indexOf(b) - there.indexOf(a)) !== sense) cost += CROSSING
        }
        return cost
      })
      moved ||= moves
    }
    if (!moved) break
  }
  return { wishes, together }
}
