/**
 * Peta Bus data. Re-run `pnpm --filter api generate:bus-map`, and keep these types in step with
 * generateBusMap.ts. Never import a map library here.
 */

export type BusMapLineKind = 'BRT' | 'AUI'

export interface BusMapLine {
  code: string
  name: string
  /** BRT, or the other lines (AUI). */
  kind: BusMapLineKind
  /** `#RRGGBB`. */
  color: string
  /** Encoded polylines that draw the line once. */
  shapes: string[]
  /** Halte codes. `TJ-${code}` is the API's id. */
  stops: string[]
}

export interface BusMap {
  attribution: string
  lines: BusMapLine[]
  /** Code to [name, lng, lat]. */
  haltes: Record<string, [string, number, number]>
  /** Rail stations: [id, lng, lat]. */
  rail: [string, number, number][]
}

export type LngLat = [number, number]

/**
 * Google's encoded polyline to [lng, lat]. See
 * https://developers.google.com/maps/documentation/utilities/polylinealgorithm
 */
export function decodePolyline(encoded: string, precision = 5): LngLat[] {
  const factor = 10 ** precision
  const out: LngLat[] = []
  let i = 0
  let lat = 0
  let lng = 0
  while (i < encoded.length) {
    for (let k = 0; k < 2; k++) {
      let shift = 0
      let result = 0
      let b: number
      do {
        b = encoded.charCodeAt(i++) - 63
        result |= (b & 0x1f) << shift
        shift += 5
      } while (b >= 0x20)
      const delta = result & 1 ? ~(result >> 1) : result >> 1
      if (k === 0) lat += delta
      else lng += delta
    }
    out.push([lng / factor, lat / factor])
  }
  return out
}

/** Halte to its lines, in the map's order. */
export function linesByHalte(map: BusMap): Map<string, string[]> {
  const index = new Map<string, string[]>()
  for (const line of map.lines) {
    for (const stop of line.stops) {
      const list = index.get(stop)
      if (list) list.push(line.code)
      else index.set(stop, [line.code])
    }
  }
  return index
}
