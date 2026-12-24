import data from '../data/map-roundels.json'
import type { CutShape } from './map-renderer'

/** Rail roundels, line letters and route pills, which a dark map leaves as drawn. Built by scripts/build-map-roundels.ts. */
export const ROUNDEL_SHAPES: CutShape[] = [
  ...data.roundels.map(([x, y, r]) => ({ ax: x, ay: y, bx: x, by: y, r, cr: r })),
  ...data.pills.map(([x, y, w, h]) => ({ ax: x - (w - h) / 2, ay: y, bx: x + (w - h) / 2, by: y, r: h / 2, cr: h / 2 }))
]

/** The same as a CSS clip over the map as <img>, in world units. */
export const ROUNDEL_CLIP = `path('${ROUNDEL_SHAPES.map(({ ax, ay, bx, r }) =>
  `M${ax} ${ay - r}H${bx}a${r} ${r} 0 0 1 0 ${r * 2}H${ax}a${r} ${r} 0 0 1 0 ${-r * 2}`).join('')}')`
