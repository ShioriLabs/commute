import { drawLine } from './model/edit'
import { emptyMap, type LineType, type MapDoc, type Point } from './model/types'

export type Spec = [id: string, type: LineType, points: [number, number][]]

/** A map from line specs, in grid squares. */
export function mapOf(...specs: Spec[]): MapDoc {
  return specs.reduce((doc, [id, type, points]) => drawLine(
    doc,
    { id, code: id, name: id, color: '#EE2733', type, badges: 'both' },
    points.map(([x, y]) => ({ x: x * 50, y: y * 50 }))
  ), emptyMap())
}

export function at(doc: MapDoc, x: number, y: number): string {
  const node = Object.values(doc.nodes).find((n: Point) => n.x === x * 50 && n.y === y * 50)
  if (!node) throw new Error(`no node at ${x},${y}`)
  return node.id
}
