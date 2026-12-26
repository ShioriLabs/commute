import type { ExpressionSpecification, LayerSpecification } from '@maplibre/maplibre-gl-style-spec'
import spec from './jp-roads.json'

// Style the roads baked by scripts/build-jp-roads.mjs. Two layers per level, right above the
// basemap's roads. Values and sources are in jp-roads.json.

export const JP_ROADS = spec

/** Source of the baked roads. Every theme reads the same tileset. */
export const ROADS_SOURCE = 'roads'

/** Bus lanes over highway over plain. */
export const PAVING_ORDER: ExpressionSpecification = ['match', ['get', 'p'], ['busLane', 'busway'], 2, 'highway', 1, 0]

/** Metres to pixels at Jakarta's latitude. One latitude is within 0.3% across the region. */
const METRES_PER_PX_Z0 = 78271.517 * Math.cos((6.2 * Math.PI) / 180)
const MAX_ZOOM = 24

const pxPerMetre = (zoom: number) => 2 ** zoom / METRES_PER_PX_Z0
const round4 = (n: number) => Math.round(n * 10000) / 10000

export function metresWide(metres: number, fromZoom: number): ExpressionSpecification {
  const px = (zoom: number) => Math.round(metres * pxPerMetre(zoom) * 1000) / 1000
  return ['interpolate', ['exponential', 2], ['zoom'], fromZoom, px(fromZoom), MAX_ZOOM, px(MAX_ZOOM)]
}

/** Width from `w`. True to scale from trueFromZoom, bolder before. */
function stripeWidth(): ExpressionSpecification {
  const at = (zoom: number, factor: number): ExpressionSpecification => ['*', ['get', 'w'], round4(pxPerMetre(zoom) * factor)]
  return [
    'interpolate', ['exponential', 2], ['zoom'],
    spec.minzoom, at(spec.minzoom, spec.boldStripeFactor),
    spec.trueFromZoom, at(spec.trueFromZoom, 1),
    MAX_ZOOM, at(MAX_ZOOM, 1)
  ]
}

const colourOf = (key: string): ExpressionSpecification => {
  const names = Object.keys(spec.colours) as (keyof typeof spec.colours)[]
  return ['match', ['get', key], ...names.flatMap(n => [n, spec.colours[n]]), spec.colours.asphalt] as unknown as ExpressionSpecification
}

/** Roads the bake leaves out, so their arrows and names can go too. */
export function jpLeftOut(): ExpressionSpecification {
  const rules = spec.rows.flatMap((row): ExpressionSpecification[] => {
    const why: ExpressionSpecification[] = []
    if ('named' in row && row.named) why.push(['!', ['has', 'name']])
    if ('hiddenAccess' in row && row.hiddenAccess) why.push(['in', ['get', 'access'], ['literal', row.hiddenAccess]])
    if (!why.length) return []
    return [['all', ['in', ['get', 'kind_detail'], ['literal', row.kindDetail]], ['any', ...why]]]
  })
  return ['any', ...rules]
}

export function jpLayers(level: 'ground' | 'bridge'): LayerSpecification[] {
  const l = level === 'ground' ? 'g' : 'b'
  return [
    {
      'id': `jp-surface-${level}`,
      'type': 'fill',
      'source': ROADS_SOURCE,
      'source-layer': 'surface',
      'minzoom': spec.minzoom,
      // Pavement and whole busways are light and dark's.
      'filter': ['all', ['==', ['get', 'l'], l], ['!', ['in', ['get', 'p'], ['literal', ['sidewalk', 'busway', 'median', 'divider']]]]],
      // Bus lanes over asphalt.
      'layout': { 'fill-sort-key': PAVING_ORDER },
      'paint': { 'fill-color': colourOf('p') }
    },
    {
      'id': `jp-paint-${level}`,
      'type': 'line',
      'source': ROADS_SOURCE,
      'source-layer': 'paint',
      'minzoom': spec.minzoom,
      // Everything but kerbs, which are light and dark's.
      'filter': ['all', ['==', ['get', 'l'], l], ['!=', ['get', 'k'], 'kerb']],
      'layout': { 'line-cap': 'butt', 'line-join': 'round' },
      'paint': { 'line-color': colourOf('c'), 'line-width': stripeWidth() }
    }
  ]
}
