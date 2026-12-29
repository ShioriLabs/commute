import type { Point } from '../model/types'
import { add, dist, right, sub } from './path'

/** A rectangle at any angle: `along` is the unit direction of its width. */
export interface Rect { at: Point, along: Point, width: number, height: number }

interface Obstacle { a: Point, b: Point, radius: number, owner: string, weight: number }

const CELL = 200
const NOBODY = new Set<string>()

/** What is already on the map, as thick strokes, for finding clear spots. */
export function createObstacles() {
  const cells = new Map<number, Obstacle[]>()
  const owned = new Map<string, { cell: Obstacle[], o: Obstacle }[]>()
  const visit = (minX: number, minY: number, maxX: number, maxY: number, each: (key: number) => void) => {
    for (let x = Math.floor(minX / CELL); x <= Math.floor(maxX / CELL); x++) {
      for (let y = Math.floor(minY / CELL); y <= Math.floor(maxY / CELL); y++) each(x * 1e6 + y)
    }
  }
  function stroke(points: Point[], radius: number, owner = '', weight = 1) {
    const own = owner ? owned.get(owner) ?? owned.set(owner, []).get(owner)! : null
    for (let i = 1; i < points.length; i++) {
      const pieces = Math.max(1, Math.ceil(dist(points[i - 1], points[i]) / CELL))
      const step = sub(points[i], points[i - 1])
      for (let k = 0; k < pieces; k++) {
        const o = { a: add(points[i - 1], step, k / pieces), b: add(points[i - 1], step, (k + 1) / pieces), radius, owner, weight }
        visit(Math.min(o.a.x, o.b.x) - radius, Math.min(o.a.y, o.b.y) - radius, Math.max(o.a.x, o.b.x) + radius, Math.max(o.a.y, o.b.y) + radius, (key) => {
          const cell = cells.get(key) ?? cells.set(key, []).get(key)!
          cell.push(o)
          own?.push({ cell, o })
        })
      }
    }
  }
  /** Calls `found` for what lies under a rectangle, leaving out owners in `known`. */
  function each(r: Rect, known: Set<string>, found: (o: Obstacle) => void) {
    // Run for every side of every label, so nothing here allocates.
    const { x: ux, y: uy } = r.along
    const hw = r.width / 2
    const hh = r.height / 2
    const reachX = Math.abs(ux) * hw + Math.abs(uy) * hh
    const reachY = Math.abs(uy) * hw + Math.abs(ux) * hh
    visit(r.at.x - reachX, r.at.y - reachY, r.at.x + reachX, r.at.y + reachY, (key) => {
      const cell = cells.get(key)
      if (!cell) return
      for (const o of cell) {
        if (known.has(o.owner)) continue
        const ax = o.a.x - r.at.x
        const ay = o.a.y - r.at.y
        const bx = o.b.x - r.at.x
        const by = o.b.y - r.at.y
        if (crosses(ax * ux + ay * uy, ay * ux - ax * uy, bx * ux + by * uy, by * ux - bx * uy, hw + o.radius, hh + o.radius)) found(o)
      }
    })
  }
  return {
    stroke,
    disc: (at: Point, radius: number, owner?: string, weight?: number) => stroke([at, at], radius, owner, weight),
    /** Stored as strokes side by side, thin enough that its corners are nearly square. */
    rect({ at, along, width, height }: Rect, owner?: string, weight?: number) {
      const [long, thick, axis] = width >= height ? [width, height, along] : [height, width, right(along)]
      const rows = Math.ceil(thick / 24)
      const radius = thick / rows / 2
      const half = long / 2 - radius
      for (let i = 0; i < rows; i++) {
        const middle = add(at, right(axis), -thick / 2 + radius * (2 * i + 1))
        stroke([add(middle, axis, -half), add(middle, axis, half)], radius, owner, weight)
      }
    },
    remove(owner: string) {
      for (const { cell, o } of owned.get(owner) ?? []) cell.splice(cell.indexOf(o), 1)
      owned.delete(owner)
    },
    hits(r: Rect): boolean {
      let hit = false
      each(r, NOBODY, () => {
        hit = true
      })
      return hit
    },
    /** Whose things lie under a rectangle. */
    owners(r: Rect): string[] {
      const found = new Set<string>()
      each(r, NOBODY, o => found.add(o.owner))
      return [...found]
    },
    /** Adds up the weights of the owners under a rectangle, each counted once. */
    cost(r: Rect, except: Set<string>): number {
      const seen = new Set(except)
      let sum = 0
      each(r, seen, (o) => {
        seen.add(o.owner)
        sum += o.weight
      })
      return sum
    }
  }
}

export type Obstacles = ReturnType<typeof createObstacles>

/** Whether the segment from a to b enters a box centred on the origin. */
function crosses(ax: number, ay: number, bx: number, by: number, hw: number, hh: number): boolean {
  if ((ax >= hw && bx >= hw) || (ax <= -hw && bx <= -hw) || (ay >= hh && by >= hh) || (ay <= -hh && by <= -hh)) return false
  if ((Math.abs(ax) < hw && Math.abs(ay) < hh) || (Math.abs(bx) < hw && Math.abs(by) < hh)) return true
  // Both ends are outside: it enters only if the box's corners aren't all on one side.
  const dx = bx - ax
  const dy = by - ay
  return Math.abs(ax * dy - ay * dx) < Math.abs(dy) * hw + Math.abs(dx) * hh
}
