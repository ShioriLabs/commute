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
  const texts = new Map(doc.lines.map(l => [l.id, textsOf(l)]))
  for (const corridor of corridors.list) {
    const { nodes, offsets } = corridor
    const at = nodes.map(id => doc.nodes[id])
    const users = doc.lines.filter(l => corridor.order.includes(l.id))
    const edge = (segment: number, sign: number) => Math.max(...users.map(l => offsets[segment][l.id] * sign + LINE[l.type].outline / 2))
    const all = nodes.slice(1).map((id, i) => {
      const length = dist(at[i], at[i + 1])
      const key = segmentKey(nodes[i], id)
      const words = users.filter(l => l.beside && !l.codes && l.sections[key] !== 'planned')
        .map(line => ({ line, text: texts.get(line.id)!.get(key)! }))
        .filter(w => w.text)
        .map(w => ({ ...w, width: textWidth(w.text, 'narrow-bold', BESIDE.size) }))
      return { segment: i, a: at[i], b: at[i + 1], length, middle: 0, words }
    })
    // Where the codes change, the new ones get spots of their own.
    const parts: (typeof all)[] = []
    for (const s of all) {
      const last = parts[parts.length - 1]
      const before = last?.findLast(t => t.words.length)
      if (last && (!s.words.length || !before || !changes(before.words, s.words))) last.push(s)
      else parts.push([s])
    }
    for (const part of parts) {
      let passed = 0
      for (const s of part) {
        s.middle = passed + s.length / 2
        passed += s.length
      }
      const stretches = part.filter(s => s.words.length)
      if (!stretches.length) continue
      const count = Math.max(1, Math.round(passed / BESIDE.every))
      const taken = new Set<typeof stretches[number]>()
      for (let k = 0; k < count; k++) {
        const wanted = passed * (k + 0.5) / count
        const near = stretches
          .filter(s => !taken.has(s) && Math.abs(s.middle - wanted) <= passed / count / 2 + 1)
          .sort((s, t) => Math.abs(s.middle - wanted) - Math.abs(t.middle - wanted))
        /** Up to three segments that go straight on from one, as one. */
        const spans = (count: number) => near.flatMap((s) => {
          const run = part.slice(part.indexOf(s), part.indexOf(s) + count)
          const straight = run.length === count && run.every(t => !taken.has(t) && same(t.words, s.words) && dist(unit(sub(t.b, t.a)), unit(sub(s.b, s.a))) < 1e-6)
          return straight ? [{ run, a: s.a, b: run[count - 1].b, words: s.words, length: run.reduce((sum, t) => sum + t.length, 0) }] : []
        })
        // Past a station only where it won't fit between two.
        const write = (s: ReturnType<typeof spans>[number]) => {
          const forward = unit(sub(s.b, s.a))
          // Reads left to right, or upwards on vertical track.
          const flip = forward.x < -1e-6 || (Math.abs(forward.x) <= 1e-6 && forward.y > 0)
          const along = flip ? { x: -forward.x, y: -forward.y } : forward
          for (const rows of rowsOf(s.words)) {
            const width = Math.max(...rows.map(rowWidth))
            const height = cap + (rows.length - 1) * BESIDE.leading
            if (width + BESIDE.clear * 2 > s.length) continue
            for (const side of [-1, 1]) {
              const away = Math.max(...s.run.map(t => edge(t.segment, side))) + (s.run.length > 1 ? BESIDE.gapPast : BESIDE.gap) + height / 2
              for (const slide of [0, -0.25, 0.25]) {
                if (Math.abs(slide) * s.length + width / 2 + BESIDE.clear > s.length / 2) continue
                const centre = add(add(s.a, forward, s.length * (0.5 + slide)), right(forward), side * away)
                const rect: Rect = { at: centre, along, width: width + 8, height: height + 4 }
                if (obstacles.hits(rect)) continue
                obstacles.rect(rect)
                for (const t of s.run) taken.add(t)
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
        }
        for (const n of [1, 2, 3]) if (spans(n).some(write)) break
      }
    }
  }
  return out
}

/** What a line writes beside each segment of its track. */
function textsOf(line: Line): Map<string, string> {
  let text = line.besideText || line.code
  return new Map(line.path.slice(1).map((id, i) => {
    text = line.besideAt[line.path[i]] ?? text
    return [segmentKey(line.path[i], id), text.trim()]
  }))
}

const same = (a: Word[], b: Word[]) => a.length === b.length && a.every((w, i) => w.line === b[i].line && w.text === b[i].text)

/** Whether a line that's in both says something else. */
const changes = (a: Word[], b: Word[]) => a.some(w => b.some(v => v.line === w.line && v.text !== w.text))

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
