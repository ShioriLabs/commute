import { bendBetween, startsDiagonal } from './edit'
import { isStrip, newId, type Area, type IconName, type MapDoc, type MapIcon, type MapText, type Point, type TextStyle } from './types'

/** Areas, texts and icons: things on the map that no line runs through. */
export type DecorKind = 'area' | 'text' | 'icon'
export interface DecorRef { kind: DecorKind, id: string }

export function addArea(doc: MapDoc, area: Omit<Area, 'id' | 'width'>): { doc: MapDoc, id: string } {
  const id = newId('a')
  return { doc: { ...doc, areas: [...doc.areas, { width: 40, ...area, id }] }, id }
}

export function addText(doc: MapDoc, at: Point, style: TextStyle, text: string): { doc: MapDoc, id: string } {
  const id = newId('t')
  return { doc: { ...doc, texts: [...doc.texts, { id, x: at.x, y: at.y, text, style, turn: 0 }] }, id }
}

export function addIcon(doc: MapDoc, at: Point, icon: IconName): { doc: MapDoc, id: string } {
  const id = newId('i')
  return { doc: { ...doc, icons: [...doc.icons, { id, x: at.x, y: at.y, icon }] }, id }
}

const change = <T extends { id: string }>(list: T[], id: string, c: Partial<NoInfer<T>>) => list.map(i => i.id === id ? { ...i, ...c } : i)

export const updateArea = (doc: MapDoc, id: string, c: Partial<Pick<Area, 'kind' | 'points' | 'width'>>): MapDoc => ({ ...doc, areas: change(doc.areas, id, c) })
export const updateText = (doc: MapDoc, id: string, c: Partial<Pick<MapText, 'text' | 'style' | 'turn'>>): MapDoc => ({ ...doc, texts: change(doc.texts, id, c) })
export const updateIcon = (doc: MapDoc, id: string, c: Partial<Pick<MapIcon, 'icon'>>): MapDoc => ({ ...doc, icons: change(doc.icons, id, c) })

export function moveDecor(doc: MapDoc, { kind, id }: DecorRef, by: Point): MapDoc {
  const moved = <T extends Point>(p: T): T => ({ ...p, x: p.x + by.x, y: p.y + by.y })
  if (kind === 'area') return { ...doc, areas: doc.areas.map(a => a.id === id ? { ...a, points: a.points.map(moved) } : a) }
  if (kind === 'text') return { ...doc, texts: doc.texts.map(t => t.id === id ? moved(t) : t) }
  return { ...doc, icons: doc.icons.map(i => i.id === id ? moved(i) : i) }
}

export function deleteDecor(doc: MapDoc, { kind, id }: DecorRef): MapDoc {
  const without = <T extends { id: string }>(list: T[]) => list.filter(i => i.id !== id)
  if (kind === 'area') return { ...doc, areas: without(doc.areas) }
  if (kind === 'text') return { ...doc, texts: without(doc.texts) }
  return { ...doc, icons: without(doc.icons) }
}

/** Moves a corner. A box stays a box: the corners beside it follow. */
export function moveCorner(doc: MapDoc, id: string, corner: number, to: Point): MapDoc {
  const area = doc.areas.find(a => a.id === id)!
  const from = area.points[corner]
  const box = area.kind === 'connection' && isBox(area.points)
  const ends = isRing(area) ? [0, area.points.length - 1] : []
  const points = area.points.map((p, i) => {
    if (i === corner || (ends.includes(corner) && ends.includes(i))) return to
    if (!box) return p
    return { x: p.x === from.x ? to.x : p.x, y: p.y === from.y ? to.y : p.y }
  })
  // A box squeezed flat would have nothing left to grab.
  if (box && !isBox(points)) return doc
  return updateArea(doc, id, { points })
}

export function addCorner(doc: MapDoc, id: string, after: number, at: Point): MapDoc {
  const { points } = doc.areas.find(a => a.id === id)!
  return updateArea(doc, id, { points: [...points.slice(0, after + 1), at, ...points.slice(after + 1)] })
}

/** Without enough corners left, the whole area goes. */
export function deleteCorner(doc: MapDoc, id: string, corner: number): MapDoc {
  const area = doc.areas.find(a => a.id === id)!
  const { kind, points } = area
  const ring = isRing(area)
  if (kind === 'connection' || points.length <= (ring ? 4 : isStrip(kind) ? 2 : 3)) return deleteDecor(doc, { kind: 'area', id })
  if (ring && (corner === 0 || corner === points.length - 1)) return updateArea(doc, id, { points: [...points.slice(1, -1), points[1]] })
  return updateArea(doc, id, { points: points.filter((_, i) => i !== corner) })
}

export function restackArea(doc: MapDoc, id: string, by: 1 | -1): MapDoc {
  const areas = [...doc.areas]
  const from = areas.findIndex(a => a.id === id)
  if (!areas[from + by]) return doc
  ;[areas[from], areas[from + by]] = [areas[from + by], areas[from]]
  return { ...doc, areas }
}

/** A river or border that ends where it starts. */
export function isRing({ kind, points }: Area): boolean {
  const [first, last] = [points[0], points[points.length - 1]]
  return isStrip(kind) && points.length > 3 && first.x === last.x && first.y === last.y
}

export function isBox(points: Point[]): boolean {
  return points.length === 4
    && new Set(points.map(p => p.x)).size === 2
    && new Set(points.map(p => p.y)).size === 2
    && points.every((p, i) => (p.x === points[(i + 1) % 4].x) !== (p.y === points[(i + 1) % 4].y))
}

export function boxBetween(a: Point, b: Point): Point[] {
  return [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }]
}

/** Finishes a drawn outline: joins its ends with a bend if needed, and drops corners that turn nowhere. */
export function closeOutline(points: Point[]): Point[] {
  const first = points[0]
  const last = points[points.length - 1]
  const bend = bendBetween(last, first, startsDiagonal(points[points.length - 2] ?? null, last, first))
  return straighten(bend ? [...points, bend] : points, true)
}

export function straighten(points: Point[], closed: boolean): Point[] {
  const plain = points.map(({ x, y }) => ({ x, y }))
  return plain.filter((p, i) => {
    if (!closed && (i === 0 || i === plain.length - 1)) return true
    const a = plain[(i + plain.length - 1) % plain.length]
    const b = plain[(i + 1) % plain.length]
    const cross = (p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x)
    return Math.abs(cross) > 1e-6 || (p.x - a.x) * (b.x - p.x) + (p.y - a.y) * (b.y - p.y) < 0
  })
}
