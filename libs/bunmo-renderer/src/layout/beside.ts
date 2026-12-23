import { segmentKey, type Line, type MapDoc, type Point } from '../model/types'
import { BESIDE, LINE } from '../scene/style'
import { CAP_HEIGHT, textWidth } from '../scene/text'
import type { Corridors } from './corridors'
import type { Obstacles, Rect } from './obstacles'
import { add, dist, right, sub, unit } from './path'

export interface BesideText { at: Point, angle: number, text: string, line: Line }

const WORD_GAP = 12

/** Line codes written along the track, wherever a straight stretch has room beside it. */
export function placeBeside(doc: MapDoc, corridors: Corridors, obstacles: Obstacles): BesideText[] {
  const out: BesideText[] = []
  const cap = BESIDE.size * CAP_HEIGHT
  for (const corridor of corridors.list) {
    const { nodes, offsets } = corridor
    const at = nodes.map(id => doc.nodes[id])
    const users = doc.lines.filter(l => corridor.order.includes(l.id))
    const edge = (segment: number, sign: number) => Math.max(...users.map(l => offsets[segment][l.id] * sign + LINE[l.type].outline / 2))
    let passed = 0
    const stretches = nodes.slice(1).map((id, i) => {
      const length = dist(at[i], at[i + 1])
      passed += length
      const key = segmentKey(nodes[i], id)
      const words = users.filter(l => l.beside && l.sections[key] !== 'planned')
        .map(line => ({ line, text: (line.besideText || line.code).trim() }))
        .filter(w => w.text)
        .map(w => ({ ...w, width: textWidth(w.text, 'narrow-bold', BESIDE.size) }))
      return { segment: i, a: at[i], b: at[i + 1], length, middle: passed - length / 2, words }
    }).filter(s => s.words.length)
    const count = Math.max(1, Math.round(passed / BESIDE.every))
    const taken = new Set<typeof stretches[number]>()
    for (let k = 0; k < count; k++) {
      const wanted = passed * (k + 0.5) / count
      const near = stretches
        .filter(s => !taken.has(s) && Math.abs(s.middle - wanted) <= passed / count / 2 + 1)
        .sort((s, t) => Math.abs(s.middle - wanted) - Math.abs(t.middle - wanted))
      near.some((s) => {
        const forward = unit(sub(s.b, s.a))
        // Reads left to right, or upwards on vertical track.
        const flip = forward.x < -1e-6 || (Math.abs(forward.x) <= 1e-6 && forward.y > 0)
        const along = flip ? { x: -forward.x, y: -forward.y } : forward
        for (const rows of rowsOf(s.words)) {
          const width = Math.max(...rows.map(rowWidth))
          const height = cap + (rows.length - 1) * BESIDE.leading
          if (width + BESIDE.clear * 2 > s.length) continue
          for (const side of [-1, 1]) {
            const away = edge(s.segment, side) + BESIDE.gap + height / 2
            for (const slide of [0, -0.25, 0.25]) {
              if (Math.abs(slide) * s.length + width / 2 + BESIDE.clear > s.length / 2) continue
              const centre = add(add(s.a, forward, s.length * (0.5 + slide)), right(forward), side * away)
              const rect: Rect = { at: centre, along, width: width + 8, height: height + 4 }
              if (obstacles.hits(rect)) continue
              obstacles.rect(rect)
              taken.add(s)
              rows.forEach((row, r) => {
                let x = -rowWidth(row) / 2
                const y = -height / 2 + cap + r * BESIDE.leading
                for (const w of row) {
                  out.push({ at: add(add(centre, along, x), right(along), y), angle: Math.atan2(along.y, along.x), text: w.text, line: w.line })
                  x += w.width + WORD_GAP
                }
              })
              return true
            }
          }
        }
        return false
      })
    }
  }
  return out
}

type Word = { line: Line, text: string, width: number }

const rowWidth = (row: Word[]) => row.reduce((sum, w) => sum + w.width + WORD_GAP, -WORD_GAP)

/** One row, or two where one is too long. */
function rowsOf(words: Word[]): Word[][][] {
  if (words.length < 2) return [[words]]
  let best = 1
  const longest = (i: number) => Math.max(rowWidth(words.slice(0, i)), rowWidth(words.slice(i)))
  for (let i = 2; i < words.length; i++) if (longest(i) < longest(best)) best = i
  return [[words], [words.slice(0, best), words.slice(best)]]
}
