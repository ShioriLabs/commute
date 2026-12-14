/*
 * Decides, per points.json entry, whether its marker moved in a new map edition and
 * where to. Pure: disc and word lookups are injected so tests can fake them.
 */

import { nearestDisc, sameKind, type Disc } from './map-discs'
import type { PdfWord } from './map-pdf'

export interface MapPoint {
  id: string
  station?: string
  ax: number
  ay: number
  bx: number
  by: number
  r: number
  [extra: string]: unknown
}

type Rect = [number, number, number, number]
export type DiscSource = (rect: Rect) => Disc[] | Promise<Disc[]>

/** A marker is "still there" within this. Normal re-export jitter is <=2.6u. */
export const HOLD = 4
/** How far a moved marker may be found from its old place (Bogor line moved ~200). */
export const SEARCH = 600
/** Rigid shifts and new shapes are only looked for this close. */
export const SHIFT = 150
const LOOK = 40

export type Status = 'unchanged' | 'not-checkable' | 'moved' | 'manual'
export type Rule = 'number' | 'shift' | 'set'

export interface Outcome {
  id: string
  status: Status
  rule?: Rule
  from: [number, number, number, number]
  to?: [number, number, number, number]
  note?: string
}

export interface RefitInput {
  points: MapPoint[]
  before: DiscSource
  after: DiscSource
  words: PdfWord[]
  /** Station id -> printed roundel numbers, e.g. KCI-DPB -> ["B20", "AB01"]. */
  numbers: Map<string, string[]>
  /** Visit points grouped by render cell so a cell renders once; output keeps file order. */
  visitKey?: (p: MapPoint) => string
}

const r1 = (v: number) => Math.round(v * 10) / 10

function ends(p: MapPoint): [number, number][] {
  const a: [number, number] = [p.ax, p.ay]
  if (p.ax === p.bx && p.ay === p.by) return [a]
  return [a, [p.bx, p.by]]
}

const around = (x: number, y: number, d: number): Rect => [x - d, y - d, x + d, y + d]

/** a = leftmost, ties (within 2u) broken by topmost. */
function ordered(discs: Disc[]): Disc[] {
  return [...discs].sort((p, q) => (Math.abs(p.cx - q.cx) > 2 ? p.cx - q.cx : p.cy - q.cy))
}

function shape(discs: Disc[]): [number, number, number, number] {
  const [a, b = a] = ordered(discs)
  return [r1(a.cx), r1(a.cy), r1(b.cx), r1(b.cy)]
}

/** "B" stacked over "20": the letter word sits ~14u above the digits, same column. Case matters (B24 Cilebut, b24 Cibinong). */
export function findNumber(words: PdfWord[], number: string, near: [number, number], within: number): [number, number][] {
  const m = /^([A-Za-z]+)(\d+)$/.exec(number)
  if (!m) return []
  const letters = m[1]
  const digits = m[2]
  const out: [number, number][] = []
  for (const d of words) {
    if (d.text !== digits) continue
    if (Math.hypot(d.cx - near[0], d.cy - near[1]) > within) continue
    const l = words.find(w => w.text === letters && Math.abs(w.cx - d.cx) < 6 && d.cy - w.cy > 6 && d.cy - w.cy < 25)
    if (l) out.push([d.cx, (l.cy + d.cy) / 2])
  }
  return out
}

export async function refitPoints(input: RefitInput): Promise<Outcome[]> {
  const { points, before, after, words, numbers } = input
  const stationCount = new Map<string, number>()
  for (const p of points) stationCount.set(p.station ?? p.id, (stationCount.get(p.station ?? p.id) ?? 0) + 1)

  const claimedBy = (d: Disc, self: MapPoint) =>
    points.some(o => o !== self && ends(o).some(([x, y]) => Math.hypot(d.cx - x, d.cy - y) <= HOLD))

  const out: Outcome[] = []
  const visit = input.visitKey ? [...points].sort((p, q) => (input.visitKey!(p) < input.visitKey!(q) ? -1 : input.visitKey!(p) > input.visitKey!(q) ? 1 : 0)) : points
  for (const p of visit) {
    const from: [number, number, number, number] = [p.ax, p.ay, p.bx, p.by]
    const es = ends(p)
    const afterHit = await Promise.all(es.map(async ([x, y]) => nearestDisc(await after(around(x, y, LOOK)), x, y, HOLD)))
    if (afterHit.every(Boolean)) {
      out.push({ id: p.id, status: 'unchanged', from })
      continue
    }
    const beforeHit = await Promise.all(es.map(async ([x, y]) => nearestDisc(await before(around(x, y, LOOK)), x, y, HOLD)))
    if (es.every((_, i) => afterHit[i] || !beforeHit[i])) {
      out.push({ id: p.id, status: 'not-checkable', from })
      continue
    }

    const station = p.station ?? p.id
    const cx = (p.ax + p.bx) / 2
    const cy = (p.ay + p.by) / 2

    // 1. The station's own number, printed inside its roundel.
    const nums = numbers.get(station) ?? []
    if (nums.length && stationCount.get(station) === 1) {
      const found: Disc[] = []
      let ambiguous = false
      for (const n of nums) {
        const hits: Disc[] = []
        for (const [x, y] of findNumber(words, n, [cx, cy], SEARCH)) {
          const d = nearestDisc(await after(around(x, y, LOOK)), x, y, 15)
          if (d && !hits.some(h => Math.hypot(h.cx - d.cx, h.cy - d.cy) < 2)) hits.push(d)
        }
        if (hits.length > 1) ambiguous = true
        if (hits.length === 1) found.push(hits[0])
      }
      if (!ambiguous && found.length >= 1 && found.length <= 2) {
        out.push({ id: p.id, status: 'moved', rule: 'number', from, to: shape(found), note: nums.join('+') })
        continue
      }
    }

    // 2. Rigid shift: every end's old disc reappears, same kind, by one common offset.
    const xs = es.map(e => e[0])
    const ys = es.map(e => e[1])
    const region: Rect = [Math.min(...xs) - SHIFT - LOOK, Math.min(...ys) - SHIFT - LOOK, Math.max(...xs) + SHIFT + LOOK, Math.max(...ys) + SHIFT + LOOK]
    const pool = (await after(region)).filter(d => !claimedBy(d, p))
    const anchors = es.map((_, i) => beforeHit[i]).filter((d): d is Disc => d !== null)
    const shifts: { tx: number, ty: number, hits: Disc[] }[] = []
    const a0 = anchors[0]
    for (const cand of a0 ? pool.filter(d => sameKind(d, a0)) : []) {
      const tx = cand.cx - a0.cx
      const ty = cand.cy - a0.cy
      if (Math.hypot(tx, ty) > SHIFT || Math.hypot(tx, ty) <= HOLD) continue
      const hits = anchors.map(b => pool.find(d => sameKind(d, b) && Math.hypot(d.cx - (b.cx + tx), d.cy - (b.cy + ty)) <= 2))
      if (hits.every(Boolean) && !shifts.some(s => Math.hypot(s.tx - tx, s.ty - ty) < 1)) shifts.push({ tx, ty, hits: hits as Disc[] })
    }
    if (shifts.length === 1) {
      const { tx, ty, hits } = shifts[0]
      const moved = es.map(([x, y], i) => {
        const hit = beforeHit[i] ? hits[anchors.indexOf(beforeHit[i]!)] : null
        return hit ? [r1(hit.cx), r1(hit.cy)] : [r1(x + tx), r1(y + ty)]
      })
      const [ma, mb = ma] = moved
      out.push({ id: p.id, status: 'moved', rule: 'shift', from, to: [ma[0], ma[1], mb[0], mb[1]], note: `${r1(tx)},${r1(ty)}` })
      continue
    }

    // 3. Same number of same-kind discs nearby, now in a new shape (a stacked pair become a pill).
    if (es.length === 2 && anchors.length === 2) {
      const set = pool.filter(d => anchors.some(b => sameKind(d, b)) && Math.hypot(d.cx - cx, d.cy - cy) <= SHIFT)
      if (set.length === 2) {
        out.push({ id: p.id, status: 'moved', rule: 'set', from, to: shape(set) })
        continue
      }
    }

    out.push({
      id: p.id,
      status: 'manual',
      from,
      note: shifts.length > 1 ? `${shifts.length} possible shifts` : nums.length ? `numbers ${nums.join('+')} not found` : 'no unique match'
    })
  }
  const index = new Map(points.map((p, i) => [p.id, i]))
  return out.sort((a, b) => index.get(a.id)! - index.get(b.id)!)
}

/** Applies moves in place; returns ids whose ends changed. */
export function applyMoves(points: MapPoint[], outcomes: Outcome[]): string[] {
  const byId = new Map(outcomes.filter(o => o.status === 'moved' && o.to).map(o => [o.id, o.to!]))
  const changed: string[] = []
  for (const p of points) {
    const to = byId.get(p.id)
    if (!to) continue
    ;[p.ax, p.ay, p.bx, p.by] = to
    changed.push(p.id)
  }
  return changed
}
