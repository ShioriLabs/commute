import { mainId } from '../model/branches'
import type { MapDoc, Point } from '../model/types'
import type { Scene } from '../scene/build-scene'
import { hitTest } from '../scene/hit-test'

export type Tap =
  | { kind: 'station', id: string, name: string, ref?: string }
  | { kind: 'line', id: string }

/** The station or line under a point. Names, icons and areas on top of a line don't block it. */
export function tapAt(doc: MapDoc, scene: Scene, p: Point, slack: number): Tap | null {
  let hit = hitTest(doc, scene, p, slack)
  if (hit?.kind === 'text' || hit?.kind === 'icon') hit = hitTest(doc, scene, p, slack, false)
  if (hit?.kind === 'line') return { kind: 'line', id: mainId(doc.lines.find(l => l.id === hit.id)!) }
  if (hit?.kind !== 'node') return null
  const { id } = hit
  const { station } = doc.nodes[id]
  if (station) return { kind: 'station', id, name: station.name, ...station.ref && { ref: station.ref } }
  // A bend belongs to whichever line is on top there.
  const line = doc.lines.findLast(l => l.path.includes(id))
  return line ? { kind: 'line', id: mainId(line) } : null
}
