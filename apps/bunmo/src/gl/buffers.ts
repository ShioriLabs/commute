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

export function buildBuffers(shapes: Shape[]): SceneBuffers {
  const texts = new Map(shapes.filter(s => s.kind === 'text').map(s => [s, layoutText(s.text, s.font, s.size).glyphs]))
  let shapeCount = 0
  let textCount = 0
  for (const s of shapes) {
    if (s.kind === 'stroke') shapeCount += s.points.length - 1
    else if (s.kind === 'disc') shapeCount++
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
    out.shapes.quad.set(CORNERS, si * 8)
    for (let v = 0; v < 4; v++) {
      out.shapes.axis.set([ax, ay, bx, by], si * 16 + v * 4)
      out.shapes.radii.set([outer, inner], si * 8 + v * 2)
      out.shapes.color.set(color, si * 16 + v * 4)
    }
    si++
  }
  for (const s of shapes) {
    const color = rgba(s.color)
    if (s.kind === 'stroke') {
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
          out.text.position.set([l, t, r, t, l, b, r, b], ti * 8)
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
  for (let i = 0; i < count; i++) out.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6)
  return out
}
