/**
 * Map assets needed before the manifest loads, versioned at build time. The renderer uses the
 * runtime manifest.
 */
import manifest from '../../public/maps/fdtj/manifest.json'

export const MAP_BUILD: string = manifest.build

/** Never version this; it tells the version. */
export const MAP_MANIFEST_URL = '/maps/fdtj/manifest.json'

/** Never write this path by hand. Without a version, it is cached for a year. */
export const MAP_PREVIEW_URL = `/maps/fdtj/preview.webp?v=${MAP_BUILD}`

/** The renderer's own URL, so they share a cache. */
export const mapTileUrl = (r: number, c: number, tier: number) => `/maps/fdtj/tile-${r}-${c}@${tier}x.webp?v=${MAP_BUILD}`
