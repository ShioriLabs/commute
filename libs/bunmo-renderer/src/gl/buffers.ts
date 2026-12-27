import earcut from 'earcut'
import { add, dot, sub, unit } from '../layout/path'
import type { Point } from '../model/types'
import type { Shape } from '../scene/build-scene'
import { ATLAS_SIZE, DISTANCE_RANGE, layoutText } from '../scene/text'

export interface Batch { kind: 'shape' | 'text', first: number, count: number }

/** Interleaving-free vertex arrays, four vertices per quad, plus the order to draw them in. */
export interface SceneBuffers {
  shapes: { quad: Float32Array, axis: Float32Array, radii: Float32Array, color: Uint8Array, count: number }
  text: { position: Float32Array, uv: Float32Array, color: Uint8Array, expand: Float32Array, count: number }
  batches: Batch[]
}

const CORNERS = [-1, -1, 1, -1, -1, 1, 1, 1]

function rgba(hex: string): [number, number, number, number] {
  const part = (i: number) => parseInt(hex.slice(i, i + 2), 16)
  return [part(1), part(3), part(5), hex.length > 7 ? part(7) : 255]
}

function smallerSide(points: Point[]): number {
  const [xs, ys] = [points.map(p => p.x), points.map(p => p.y)]
  return Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
}

/** Inner radius that marks a border as thin as the screen allows. Its outer one says when it fades, or it would swamp tiny shapes. */
const HAIRLINE = -2

function triangulate(points: Point[], holes: Point[][] = []): Point[][] {
  const all = [points, ...holes].flat()
  const starts: number[] = []
  let count = points.length
  for (const hole of holes) {
    starts.push(count)
    count += hole.length
  }
  const index = earcut(all.flatMap(p => [p.x, p.y]), starts)
  return Array.from({ length: index.length / 3 }, (_, i) => [all[index[i * 3]], all[index[i * 3 + 1]], all[index[i * 3 + 2]]])
}

export function buildBuffers(shapes: Shape[]): SceneBuffers {
  const triangles = new Map(shapes.filter(s => s.kind === 'fill').map(s => [s, triangulate(s.points, s.holes)]))
  const texts = new Map(shapes.filter(s => s.kind === 'text').map(s => [s, layoutText(s.text, s.font, s.size).glyphs]))
  let shapeCount = 0
  let textCount = 0
  for (const s of shapes) {
    if (s.kind === 'stroke') shapeCount += s.points.length - 1
    else if (s.kind === 'disc') shapeCount++
    else if (s.kind === 'fill') shapeCount += triangles.get(s)!.length + [s.points, ...s.holes ?? []].reduce((n, r) => n + r.length, 0)
    else textCount += texts.get(s)!.length * (s.halo > 0 ? 2 : 1)
  }
  const out: SceneBuffers = {
    shapes: {
      quad: new Float32Array(shapeCount * 8),
      axis: new Float32Array(shapeCount * 16),
      radii: new Float32Array(shapeCount * 8),
      color: new Uint8Array(shapeCount * 16),
      count: shapeCount
    },
    text: {
      position: new Float32Array(textCount * 8),
      uv: new Float32Array(textCount * 8),
      color: new Uint8Array(textCount * 16),
      expand: new Float32Array(textCount * 4),
      count: textCount
    },
    batches: []
  }
  let si = 0
  let ti = 0
  const extend = (kind: Batch['kind'], first: number, count: number) => {
    if (!count) return
    const last = out.batches[out.batches.length - 1]
    if (last?.kind === kind) last.count += count
    else out.batches.push({ kind, first, count })
  }
  const capsule = (ax: number, ay: number, bx: number, by: number, outer: number, inner: number, color: number[]) => {
    // Runs for every piece of the map on every edit, so nothing here allocates.
    const { quad, axis, radii } = out.shapes
    quad.set(CORNERS, si * 8)
    for (let v = 0; v < 4; v++) {
      const i = si * 16 + v * 4
      const j = si * 8 + v * 2
      axis[i] = ax
      axis[i + 1] = ay
      axis[i + 2] = bx
      axis[i + 3] = by
      radii[j] = outer
      radii[j + 1] = inner
      out.shapes.color.set(color, i)
    }
    si++
  }
  // A plain triangle: its corners go where the quad's would, and a radius below zero says so.
  const triangle = (points: Point[], color: number[]) => {
    const [a, b, c] = points
    out.shapes.quad.set([a.x, a.y, b.x, b.y, c.x, c.y, c.x, c.y], si * 8)
    for (let v = 0; v < 4; v++) {
      out.shapes.radii.set([-1, 0], si * 8 + v * 2)
      out.shapes.color.set(color, si * 16 + v * 4)
    }
    si++
  }
  for (const s of shapes) {
    const color = rgba(s.color)
    if (s.kind === 'fill') {
      const first = si
      for (const t of triangles.get(s)!) triangle(t, color)
      // The border also hides the triangles' hard edges. With no radius it is a hairline, a pixel wide at any zoom.
      const fade = s.radius ? 0 : smallerSide(s.points) * 0.03
      for (const ring of [s.points, ...s.holes ?? []]) {
        ring.forEach((p, i) => {
          const q = ring[(i + 1) % ring.length]
          capsule(p.x, p.y, q.x, q.y, s.radius || fade, s.radius ? 0 : HAIRLINE, color)
        })
      }
      extend('shape', first, si - first)
    } else if (s.kind === 'stroke' && s.flat) {
      const first = si
      const last = s.points.length - 1
      for (let i = 1; i <= last; i++) {
        const [a, b] = [s.points[i - 1], s.points[i]]
        const d = unit(sub(b, a))
        // Inner joints overlap a little, or bends would show gaps on the outside.
        const lap = (from: Point, to: Point, next: Point) => {
          const e = unit(sub(next, to))
          const f = unit(sub(to, from))
          return s.width / 2 * Math.tan(Math.acos(Math.max(-1, Math.min(1, dot(e, f)))) / 2) + 0.2
        }
        const start = i > 1 ? add(a, d, -lap(s.points[i - 2], a, b)) : a
        const end = i < last ? add(b, d, lap(a, b, s.points[i + 1])) : b
        capsule(start.x, start.y, end.x, end.y, s.width / 2, -1, color)
      }
      extend('shape', first, si - first)
    } else if (s.kind === 'stroke') {
      const first = si
      for (let i = 1; i < s.points.length; i++) {
        capsule(s.points[i - 1].x, s.points[i - 1].y, s.points[i].x, s.points[i].y, s.width / 2, 0, color)
      }
      extend('shape', first, si - first)
    } else if (s.kind === 'disc') {
      capsule(s.at.x, s.at.y, s.at.x, s.at.y, s.radius, s.inner, color)
      extend('shape', si - 1, 1)
    } else {
      const first = ti
      const glyphs = texts.get(s)!
      const [w, h] = ATLAS_SIZE
      // All halos before any letter, or each halo would eat into its neighbour.
      const passes: [number[], number][] = s.halo > 0 ? [[[255, 255, 255, 255], s.halo], [color, 0]] : [[color, 0]]
      for (const [fill, halo] of passes) {
        for (const g of glyphs) {
          const [l, t] = [s.at.x + g.left, s.at.y + g.top]
          const [r, b] = [l + g.width, t + g.height]
          const corners = [l, t, r, t, l, b, r, b]
          if (s.angle) {
            const [cos, sin] = [Math.cos(s.angle), Math.sin(s.angle)]
            for (let v = 0; v < 8; v += 2) {
              const [x, y] = [corners[v] - s.at.x, corners[v + 1] - s.at.y]
              corners[v] = s.at.x + x * cos - y * sin
              corners[v + 1] = s.at.y + x * sin + y * cos
            }
          }
          out.text.position.set(corners, ti * 8)
          const [u0, v0, u1, v1] = [g.u / w, g.v / h, (g.u + g.uw) / w, (g.v + g.vh) / h]
          out.text.uv.set([u0, v0, u1, v0, u0, v1, u1, v1], ti * 8)
          const expand = Math.min(0.47, halo * (g.uw / g.width) / DISTANCE_RANGE)
          for (let v = 0; v < 4; v++) {
            out.text.color.set(fill, ti * 16 + v * 4)
            out.text.expand[ti * 4 + v] = expand
          }
          ti++
        }
      }
      extend('text', first, ti - first)
    }
  }
  return out
}

export function quadIndices(count: number): Uint32Array {
  const out = new Uint32Array(count * 6)
  for (let i = 0; i < count; i++) {
    const at = i * 6
    const v = i * 4
    out[at] = v
    out[at + 1] = out[at + 4] = v + 1
    out[at + 2] = out[at + 3] = v + 2
    out[at + 5] = v + 3
  }
  return out
}
