import { isRail, type Point } from '../model/types'
import type { Scene, Shape } from './build-scene'
import { BRT_MARKER, LOOSE_MARKER, RAIL_MARKER } from './style'

/** Rings around a station's markers, to show it is selected. */
export function markerRings(scene: Scene, node: string, color: string): Shape[] {
  const ring = (at: Point, r: number): Shape => ({ kind: 'disc', at, radius: r + 9, inner: r + 4, color })
  return [
    ...scene.markers.filter(m => m.node === node).map(m => ring(m.at, isRail(m.line.type) ? RAIL_MARKER.outer : BRT_MARKER.outer)),
    ...scene.loose.filter(l => l.node === node).map(l => ring(l.at, LOOSE_MARKER.radius))
  ]
}
