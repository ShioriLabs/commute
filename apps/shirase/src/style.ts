import { layers as basemapLayers, namedFlavor, type Flavor } from '@protomaps/basemaps'
import { convertFilter, type ExpressionSpecification, type FilterSpecification, type LayerSpecification, type StyleSpecification } from '@maplibre/maplibre-gl-style-spec'
import { APPLE_DARK, APPLE_LIGHT, FOOTBRIDGE_OPACITY, NEAR_FROM_ZOOM, type Palette } from './flavors'
import { JP_ROADS, jpLayers, jpLeftOut, metresWide, ROADS_SOURCE } from './jp-roads'
import POIS from './pois.json'
import { appleRoadLayers, restyleAppleRoad } from './roads'

// Build the MapLibre styles at /styles/{theme}.json from Protomaps' layers: Indonesian labels, PT
// Sans fonts, an empty `commute-overlay` layer for the apps, and our own roads from z17.

type BakedRoads = { kind: 'apple', palette: Palette } | { kind: 'jp' }

export const THEMES: Record<'light' | 'dark' | 'jp', { flavor: Flavor, sprite: string, bakedRoads: BakedRoads }> = {
  light: { flavor: APPLE_LIGHT.flavor, sprite: POIS.themes.light.sprite, bakedRoads: { kind: 'apple', palette: APPLE_LIGHT } },
  dark: { flavor: APPLE_DARK.flavor, sprite: POIS.themes.dark.sprite, bakedRoads: { kind: 'apple', palette: APPLE_DARK } },
  jp: { flavor: namedFlavor('light'), sprite: 'light', bakedRoads: { kind: 'jp' } }
}

export type Theme = keyof typeof THEMES

export const isTheme = (value: string): value is Theme => Object.hasOwn(THEMES, value)

/** Apps insert their layers before this one. */
export const OVERLAY_LAYER_ID = 'commute-overlay'

const SOURCE = 'protomaps'

/** Deck width, and where footbridges start. */
export const FOOTBRIDGE_M = 3
export const FOOTBRIDGE_FROM_ZOOM = 15
function footbridgeWidth(): ExpressionSpecification {
  const [, , , z0, px0, z1, px1] = metresWide(FOOTBRIDGE_M, 16) as [string, unknown, unknown, number, number, number, number]
  // At least 1.5 px until true to scale.
  return ['interpolate', ['exponential', 2], ['zoom'], FOOTBRIDGE_FROM_ZOOM, 1.5, z0, Math.max(1.5, px0), z1, px1]
}

/** Layers the baked surfaces replace. */
const BASE_ROADS_UNDER_SURFACE = /^roads_(bridges_)?(minor|minor_service|major|highway|link)(_casing(_early|_late)?)?$/

/** Places people navigate by. Bus stops are left out; Peta Bus draws them. Icons are in src/pois.json. */
export const LANDMARK_POIS = Object.keys(POIS.kinds)

/** Kinds labelled only for the names in pois.json. */
const NAMED_ONLY: Record<string, string[]> = POIS.named

/** A landmark listed by name. */
const NAMED_LANDMARK: ExpressionSpecification = ['any', ...Object.entries(NAMED_ONLY).map(([kind, names]): ExpressionSpecification =>
  ['all', ['==', ['get', 'kind'], kind], ['in', ['get', 'name'], ['literal', names]]])]

/** Any of its kind, or a listed name for named-only kinds. */
const LANDMARK_FILTER: ExpressionSpecification = ['any',
  ['in', ['get', 'kind'], ['literal', LANDMARK_POIS.filter(kind => !(kind in NAMED_ONLY))]],
  NAMED_LANDMARK]

/** Symbols that follow which roads are drawn. */
const BASE_ROAD_SYMBOLS_FOLLOWING_SURFACE = ['roads_oneway', 'roads_labels_minor']

/** A filter as an expression. Protomaps still uses legacy ones, and the two can't mix. */
function asExpression(filter: unknown): ExpressionSpecification {
  if (filter === undefined) return ['literal', true] as unknown as ExpressionSpecification
  return (isLegacyFilter(filter) ? convertFilter(filter as FilterSpecification) : filter) as ExpressionSpecification
}

/** Legacy filters name properties as bare strings, or use `none`, `!in`, `!has`. */
function isLegacyFilter(filter: unknown): boolean {
  if (!Array.isArray(filter)) return false
  const [op, first] = filter
  if (op === 'all' || op === 'any') return filter.slice(1).some(isLegacyFilter)
  if (op === 'none' || op === '!in' || op === '!has') return true
  return ['==', '!=', '<', '>', '<=', '>=', 'in'].includes(op) && typeof first === 'string'
}

const FONTS: Record<string, string> = {
  'Noto Sans Regular': 'PT Sans Regular',
  'Noto Sans Medium': 'PT Sans Bold',
  'Noto Sans Italic': 'PT Sans Italic'
}
const NARROW: Record<string, string> = {
  'PT Sans Regular': 'PT Sans Narrow Regular',
  'PT Sans Bold': 'PT Sans Narrow Bold',
  // There is no Narrow Italic.
  'PT Sans Italic': 'PT Sans Narrow Regular'
}
const NARROW_LAYERS = /^(roads_labels|roads_shields|address_label)/

/** Swap Noto faces for PT Sans, anywhere in the value. Unknown ones become Regular, or they 404. */
export function remapFonts(value: unknown, narrow: boolean): unknown {
  if (typeof value === 'string') {
    if (!value.startsWith('Noto')) return value
    const font = FONTS[value] ?? 'PT Sans Regular'
    return narrow ? NARROW[font] : font
  }
  if (Array.isArray(value)) return value.map(v => remapFonts(v, narrow))
  return value
}

export interface StyleOptions {
  /** Used in every URL. */
  origin: string
  tileset: string
  theme: Theme
}

export function buildStyle({ origin, tileset, theme }: StyleOptions): StyleSpecification {
  const { flavor, sprite, bakedRoads } = THEMES[theme]
  const layers = (basemapLayers(SOURCE, flavor, { lang: 'id' }) as LayerSpecification[]).map((layer) => {
    if (layer.type !== 'symbol' || !layer.layout?.['text-font']) return layer
    return {
      ...layer,
      layout: {
        ...layer.layout,
        'text-font': remapFonts(layer.layout['text-font'], NARROW_LAYERS.test(layer.id))
      }
    } as LayerSpecification
  })

  // End the basemap's lines where the surfaces start, or they peek out.
  for (const layer of layers) {
    if (layer.type === 'line' && BASE_ROADS_UNDER_SURFACE.test(layer.id)) {
      layer.maxzoom = Math.min(layer.maxzoom ?? 24, JP_ROADS.minzoom)
      // Never draw roads the bake leaves out, at any zoom.
      layer.filter = ['all', asExpression(layer.filter), ['!', jpLeftOut()]]
      if (bakedRoads.kind === 'apple') restyleAppleRoad(layer, bakedRoads.palette, flavor)
    }
  }
  // No casings across the city.
  if (bakedRoads.kind === 'apple') {
    for (let i = layers.length - 1; i >= 0; i--) {
      if (/_casing_early$/.test(layers[i]!.id)) layers.splice(i, 1)
    }
  }
  // Their arrows and names go too.
  const drawn: ExpressionSpecification = ['any', ['<', ['zoom'], JP_ROADS.minzoom], ['!', jpLeftOut()]]
  for (const layer of layers) {
    if (layer.type === 'symbol' && BASE_ROAD_SYMBOLS_FOLLOWING_SURFACE.includes(layer.id)) {
      layer.filter = ['all', asExpression(layer.filter), drawn]
    }
  }
  // The bake paves these from minzoom.
  if (bakedRoads.kind === 'apple') {
    const paths = layers.find(l => l.id === 'roads_other')
    if (paths?.type === 'line') {
      paths.filter = ['all', asExpression(paths.filter), ['any', ['<', ['zoom'], JP_ROADS.minzoom], ['!', ['in', ['get', 'kind_detail'], ['literal', ['sidewalk', 'pedestrian']]]]]]
    }
  }
  // Footbridges with their stairs, which OSM tags as steps. Draw the rim beside the deck, never under it.
  if (bakedRoads.kind === 'apple') {
    const { footbridge } = bakedRoads.palette
    const deck = footbridgeWidth()
    const isPath: ExpressionSpecification = ['==', ['get', 'kind'], 'path']
    const isSteps: ExpressionSpecification = ['all', isPath, ['==', ['get', 'kind_detail'], 'steps'], ['!', ['has', 'is_tunnel']]]
    for (const id of ['roads_bridges_other_casing', 'roads_bridges_other']) {
      const index = layers.findIndex(l => l.id === id)
      const layer = layers[index]
      if (layer?.type !== 'line') continue
      const rim = id.endsWith('_casing')
      // `other` bridges are busways too. Leave those.
      const footbridges: LayerSpecification = {
        ...layer,
        id: id.replace('other', 'foot'),
        filter: ['any', ['all', asExpression(layer.filter), isPath], isSteps],
        minzoom: FOOTBRIDGE_FROM_ZOOM,
        // The bake draws them from here.
        maxzoom: JP_ROADS.minzoom,
        paint: {
          'line-color': rim ? footbridge.rim : footbridge.deck,
          'line-opacity': FOOTBRIDGE_OPACITY,
          ...(rim ? { 'line-gap-width': deck, 'line-width': 1 } : { 'line-width': deck })
        }
      }
      layer.filter = ['all', asExpression(layer.filter), ['!', isPath]]
      layers.splice(index + 1, 0, footbridges)
    }
    /** The footbridge layers take the steps. */
    const paths = layers.find(l => l.id === 'roads_other')
    if (paths?.type === 'line') paths.filter = ['all', asExpression(paths.filter), ['any', ['<', ['zoom'], FOOTBRIDGE_FROM_ZOOM], ['!', isSteps]]]
  }
  // The bake draws tunnels from minzoom.
  if (bakedRoads.kind === 'apple') {
    for (const layer of layers) {
      if (layer.type === 'line' && /^roads_tunnels_(minor|minor_service|major|highway|link)(_casing)?$/.test(layer.id)) {
        layer.maxzoom = Math.min(layer.maxzoom ?? 24, JP_ROADS.minzoom)
      }
    }
  }
  // Bold street names, spaced a little.
  if (bakedRoads.kind === 'apple') {
    for (const layer of layers) {
      if (layer.type === 'symbol' && /^roads_labels_(minor|major)$/.test(layer.id) && layer.layout) {
        layer.layout['text-font'] = ['PT Sans Narrow Bold']
        // Main roads in spaced capitals.
        const major = layer.id === 'roads_labels_major'
        layer.layout['text-letter-spacing'] = major ? 0.12 : 0.05
        if (major) layer.layout['text-transform'] = 'uppercase'
      }
    }
  }
  // One name per merged road, so hide the basemap's there.
  if (bakedRoads.kind === 'apple' && JP_ROADS.merge) {
    const major = layers.find(l => l.id === 'roads_labels_major')
    const insertAt = layers.findIndex(l => l.id === 'roads_labels_minor')
    if (major?.type === 'symbol' && insertAt >= 0) {
      const merged = JP_ROADS.merge.stretches
      const area: ExpressionSpecification = ['within', {
        type: 'MultiPolygon',
        coordinates: merged.map(({ box: [w, s, e, n] }) => [[[w, s], [e, s], [e, n], [w, n], [w, s]]])
      }] as unknown as ExpressionSpecification
      const names = [...new Set(merged.map(m => m.name))]
      for (const layer of layers) {
        if (layer.type === 'symbol' && /^roads_labels_(minor|major)$/.test(layer.id)) {
          layer.filter = ['all', asExpression(layer.filter), ['any', ['<', ['zoom'], JP_ROADS.minzoom], ['!', ['in', ['get', 'name'], ['literal', names]]], ['!', area]]]
        }
      }
      layers.splice(insertAt, 0, {
        ...major,
        'id': 'roads-label-merged',
        'source': ROADS_SOURCE,
        'source-layer': 'label',
        'minzoom': JP_ROADS.minzoom,
        'filter': ['has', 'name'],
        'layout': { ...major.layout, 'text-field': ['get', 'name'] },
        // No halo, or it erases the median.
        'paint': { ...major.paint, 'text-halo-width': 0 }
      })
    }
  }
  // Landmarks only, at Protomaps' zooms.
  if (bakedRoads.kind === 'apple') {
    const pois = layers.find(l => l.id === 'pois')
    if (pois?.type === 'symbol') {
      const { flavor: { pois: colours } } = bakedRoads.palette
      if (pois.paint) {
        pois.paint['text-halo-color'] = bakedRoads.palette.poiHalo
        // Match each label to its icon.
        pois.paint['text-color'] = ['match', ['get', 'kind'],
          ...Object.entries(POIS.kinds).flatMap(([kind, [, category]]) => [kind, colours![POIS.categories[category as keyof typeof POIS.categories].text as keyof NonNullable<typeof colours>]]),
          bakedRoads.palette.poiHalo] as unknown as ExpressionSpecification
      }
      if (pois.paint) pois.paint['text-halo-width'] = 1.5
      if (pois.layout) {
        pois.layout['icon-image'] = ['concat', 'poi-', ['get', 'kind']]
        // Bold, or it is lost over buildings.
        pois.layout['text-font'] = ['PT Sans Bold']
        // Named landmarks first: Istiqlal's library used to win over it.
        pois.layout['symbol-sort-key'] = ['case', NAMED_LANDMARK, -1, ['get', 'min_zoom']]
      }
      pois.filter = ['all', LANDMARK_FILTER, ['>=', ['zoom'], ['+', ['get', 'min_zoom'], 0]]]
    }
  }
  // Opaque; half opacity looks like a ghost.
  if (bakedRoads.kind === 'apple') {
    const buildings = layers.find(l => l.id === 'buildings')
    if (buildings?.type === 'fill' && buildings.paint) buildings.paint['fill-opacity'] = 1
  }
  // The ground's near shade, faded in like the roads.
  if (bakedRoads.kind === 'apple' && bakedRoads.palette.earthNear) {
    const earth = layers.find(l => l.id === 'earth')
    if (earth?.type === 'fill' && earth.paint) earth.paint['fill-color'] = ['interpolate', ['linear'], ['zoom'], 12, flavor.earth, NEAR_FROM_ZOOM - 1, bakedRoads.palette.earthNear]
  }
  /** Right above the same level's basemap roads. */
  const baked = (level: 'ground' | 'bridge') => bakedRoads.kind === 'jp' ? jpLayers(level) : appleRoadLayers(level, bakedRoads.palette)
  layers.splice(layers.findIndex(l => l.id === 'roads_highway') + 1, 0, ...baked('ground'))
  layers.splice(layers.findIndex(l => l.id === 'roads_bridges_highway') + 1, 0, ...baked('bridge'))

  /** Below the first label; transit lines go here. */
  const firstLabel = layers.findIndex(layer => layer.type === 'symbol')
  const overlay: LayerSpecification = {
    id: OVERLAY_LAYER_ID,
    type: 'background',
    layout: { visibility: 'none' }
  }
  layers.splice(firstLabel === -1 ? layers.length : firstLabel, 0, overlay)

  return {
    version: 8,
    name: `Commute ${theme}`,
    metadata: { 'shirase:tileset': tileset, 'shirase:theme': theme },
    glyphs: `${origin}/fonts/{fontstack}/{range}.pbf`,
    sprite: `${origin}/sprites/${sprite}`,
    sources: {
      [SOURCE]: { type: 'vector', url: `${origin}/${tileset}.json` },
      [ROADS_SOURCE]: { type: 'vector', url: `${origin}/${JP_ROADS.tileset}.json` }
    },
    layers
  }
}
