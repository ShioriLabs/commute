import type { ExpressionSpecification, LayerSpecification } from '@maplibre/maplibre-gl-style-spec'
import type { Flavor } from '@protomaps/basemaps'
import { FOOTBRIDGE_OPACITY, NEAR_FROM_ZOOM, type Palette } from './flavors'
import { JP_ROADS, PAVING_ORDER, ROADS_SOURCE } from './jp-roads'

// The baked roads in light and dark: surfaces and a thin kerb, no markings. Same layer positions as jp's.

/** In pixels, so it stays thin at any zoom. */
const KERB_WIDTH: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], JP_ROADS.minzoom, 0.75, 20, 1.25, 24, 1.5]

export function appleRoadLayers(level: 'ground' | 'bridge', palette: Palette): LayerSpecification[] {
  const l = level === 'ground' ? 'g' : 'b'
  // Faded, under the ground roads.
  const tunnel: LayerSpecification[] = level === 'ground'
    ? [{
        'id': 'roads-tunnel',
        'type': 'fill',
        'source': ROADS_SOURCE,
        'source-layer': 'surface',
        'minzoom': JP_ROADS.minzoom,
        'filter': ['==', ['get', 'l'], 't'],
        'paint': { 'fill-color': palette.tunnel }
      }]
    : []
  return [
    ...tunnel,
    {
      'id': `roads-surface-${level}`,
      'type': 'fill',
      'source': ROADS_SOURCE,
      'source-layer': 'surface',
      'minzoom': JP_ROADS.minzoom,
      // Whole busways. Medians have their own layer.
      'filter': ['all', ['==', ['get', 'l'], l], ['!', ['in', ['get', 'p'], ['literal', ['busLane', 'median', 'divider']]]]],
      'layout': { 'fill-sort-key': PAVING_ORDER },
      'paint': {
        'fill-color': ['match', ['get', 'p'], 'busway', palette.busLane, 'highway', palette.highway, 'sidewalk', palette.pavement, palette.surface]
      }
    },
    // Keep in a separate layer, or the asphalt's outline shows across it.
    {
      'id': `roads-median-${level}`,
      'type': 'fill',
      'source': ROADS_SOURCE,
      'source-layer': 'surface',
      'minzoom': JP_ROADS.minzoom,
      'filter': ['all', ['==', ['get', 'l'], l], ['in', ['get', 'p'], ['literal', ['median', 'divider']]]],
      'paint': { 'fill-color': ['match', ['get', 'p'], 'median', palette.median, palette.divider] }
    },
    {
      'id': `roads-kerb-${level}`,
      'type': 'line',
      'source': ROADS_SOURCE,
      'source-layer': 'paint',
      'minzoom': JP_ROADS.minzoom,
      'filter': ['all', ['==', ['get', 'l'], l], ['==', ['get', 'k'], 'kerb']],
      'layout': { 'line-join': 'round' },
      'paint': { 'line-color': palette.kerb, 'line-width': KERB_WIDTH }
    },
    ...(level === 'ground' ? footbridgeLayers(palette) : [])
  ]
}

/** The deck and its rim, over ground roads and under bridges. No antialiasing, or tile edges show. */
function footbridgeLayers(palette: Palette): LayerSpecification[] {
  return [
    {
      'id': 'roads-footbridge',
      'type': 'fill',
      'source': ROADS_SOURCE,
      'source-layer': 'surface',
      'minzoom': JP_ROADS.minzoom,
      'filter': ['all', ['==', ['get', 'l'], 'f'], ['==', ['get', 'p'], 'footbridge']],
      'paint': { 'fill-color': palette.footbridge.deck, 'fill-opacity': FOOTBRIDGE_OPACITY, 'fill-antialias': false }
    },
    {
      'id': 'roads-footbridge-rim',
      'type': 'line',
      'source': ROADS_SOURCE,
      'source-layer': 'paint',
      'minzoom': JP_ROADS.minzoom,
      'filter': ['all', ['==', ['get', 'l'], 'f'], ['==', ['get', 'k'], 'kerb']],
      'layout': { 'line-join': 'miter' },
      'paint': { 'line-color': palette.footbridge.rim, 'line-opacity': FOOTBRIDGE_OPACITY, 'line-width': 1 }
    }
  ]
}

/**
 * Shape the basemap's roads for light and dark: no casings across the city, wider main roads, and
 * colours that lead into the baked surfaces.
 */
export const CASINGS_FROM = 14

/** Protomaps' `major` runs from trunk to tertiary. Widen by class, or the city turns into a mesh. */
const MAJOR_WIDTH: ExpressionSpecification = ['match', ['get', 'kind_detail'], ['trunk', 'primary'], 1.6, 'secondary', 1.25, 0.85]

export const ROAD_WIDTH: Record<RoadClass, number | ExpressionSpecification> = { highway: 1.6, major: MAJOR_WIDTH, link: 1.3, minor: 1.15, minor_service: 1 }

type RoadClass = 'highway' | 'major' | 'link' | 'minor' | 'minor_service'

const classOf = (id: string): RoadClass => {
  const match = /^roads_(?:bridges_)?(minor_service|minor|major|highway|link)/.exec(id)
  if (!match) throw new Error(`not a road layer: ${id}`)
  return match[1] as RoadClass
}

/** Multiply every output of a zoom-interpolated width. */
export function scaleWidth(width: unknown, factor: number | ExpressionSpecification): unknown {
  if (factor === 1 || width === undefined) return width
  const times = (v: number) => typeof factor === 'number' ? Math.round(v * factor * 1000) / 1000 : v === 0 ? 0 : ['*', v, factor]
  if (typeof width === 'number') return times(width)
  if (Array.isArray(width) && width[0] === 'interpolate') {
    return width.map((v, i) => (i >= 4 && (i - 4) % 2 === 0 && typeof v === 'number' ? times(v) : v))
  }
  throw new Error(`unhandled width ${JSON.stringify(width)}`)
}

export function restyleAppleRoad(layer: LayerSpecification, palette: Palette, flavor: Flavor): void {
  if (layer.type !== 'line' || !layer.paint) return
  const kind = classOf(layer.id)
  const factor = ROAD_WIDTH[kind]
  if (layer.id.includes('_casing')) {
    layer.minzoom = Math.max(layer.minzoom ?? 0, CASINGS_FROM)
    layer.paint['line-gap-width'] = scaleWidth(layer.paint['line-gap-width'], factor) as never
    layer.paint['line-color'] = ['interpolate', ['linear'], ['zoom'], NEAR_FROM_ZOOM - 1, layer.paint['line-color'] as string, NEAR_FROM_ZOOM, palette.kerb]
    return
  }
  layer.paint['line-width'] = scaleWidth(layer.paint['line-width'], factor) as never
  const far = { highway: flavor.highway, major: flavor.major, link: flavor.link, minor: flavor.minor_b, minor_service: flavor.minor_service }[kind]
  const city: string | ExpressionSpecification = kind === 'highway'
    ? palette.city.highway
    : kind === 'minor' || kind === 'minor_service'
      ? palette.city.minor
      : kind === 'major' ? ['match', ['get', 'kind_detail'], 'tertiary', palette.city.minor, palette.city.road] : palette.city.road
  const near = kind === 'highway' ? palette.highway : palette.surface
  layer.paint['line-color'] = ['interpolate', ['linear'], ['zoom'], 11, city, CASINGS_FROM, far, NEAR_FROM_ZOOM - 1, far, NEAR_FROM_ZOOM, near] as ExpressionSpecification
}
