import data from '../data/map-roundels.json'
import type { CutShape } from './map-renderer'

/** Rail roundels and line letters, which a dark map leaves white-faced as drawn. Built by scripts/build-map-roundels.ts. */
export const ROUNDEL_SHAPES: CutShape[] = data.roundels.map(([x, y, r]) => ({ ax: x, ay: y, bx: x, by: y, r, cr: r }))

/** The same as a CSS clip over the map as <img>, in world units. */
export const ROUNDEL_CLIP = `path('${data.roundels.map(([x, y, r]) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0`).join('')}')`
