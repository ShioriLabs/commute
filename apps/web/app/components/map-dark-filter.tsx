import { MAP_LOOKS } from '~/lib/map-dark'
import { mapTileUrl } from '~/lib/map-assets'
import { ROUNDEL_CLIP } from '~/lib/map-roundels'
import { useThemeLook } from '~/lib/theme'
import { FDTJ_GRID, FDTJ_MAP_H, FDTJ_MAP_W } from 'utils/map-morph-camera'

/** The roundels unfiltered again, over a dark map's tiles. Sits in a layer of world units. */
export function MapRoundelFaces({ tiles, tier }: { tiles: readonly { r: number, c: number }[], tier: number | undefined }) {
  if (useThemeLook() === 'light' || tier === undefined) return null
  const tw = FDTJ_MAP_W / FDTJ_GRID
  const th = FDTJ_MAP_H / FDTJ_GRID
  return (
    <div className="absolute top-0 left-0" style={{ width: FDTJ_MAP_W, height: FDTJ_MAP_H, clipPath: ROUNDEL_CLIP }}>
      {tiles.map(({ r, c }) => (
        <img
          key={`${r}-${c}`}
          src={mapTileUrl(r, c, tier)}
          alt=""
          draggable={false}
          decoding="sync"
          className="absolute max-w-none select-none"
          style={{ left: c * tw, top: r * th, width: tw + 1, height: th + 1 }}
        />
      ))}
    </div>
  )
}

const grey = (row: string) => `${row} ${row} ${row} 0 0 0 1 0`

/*
 * mapInk (lib/map-dark.ts) for the map drawn as <img>: the home card and the open/close morphs.
 * p - m(1 - paper) + ink(1 - max), m being how white the pixel is. Only greys get that ink: coloured lines keep
 * their own colour, a touch darker than on the canvas and without its light edge. Differences rather than arithmetic, which would lose the alpha.
 */
export default function MapDarkFilter() {
  return (
    <svg width="0" height="0" className="absolute" aria-hidden>
      {(['dark', 'black'] as const).map((name) => {
        const { paper, ink } = MAP_LOOKS[name]!
        return (
          <filter key={name} id={`map-${name}`} x="0" y="0" width="1" height="1" colorInterpolationFilters="sRGB">
            <feColorMatrix in="SourceGraphic" values={grey('1 0 0 0 0')} result="r" />
            <feColorMatrix in="SourceGraphic" values={grey('0 1 0 0 0')} result="g" />
            <feColorMatrix in="SourceGraphic" values={grey('0 0 1 0 0')} result="b" />
            <feBlend in="r" in2="g" mode="darken" />
            <feBlend in2="b" mode="darken" result="min" />
            <feColorMatrix values={`${paper.map((v, i) => [0, 1, 2].map(j => j === i ? (1 - v) / 0.75 : 0).join(' ') + ` 0 ${-(1 - v) / 3}`).join(' ')} 0 0 0 1 0`} result="white" />
            <feBlend in="r" in2="g" mode="lighten" />
            <feBlend in2="b" mode="lighten" result="max" />
            <feBlend in="max" in2="min" mode="difference" />
            <feColorMatrix values={grey('-9 0 0 0 2.26')} result="greyness" />
            <feColorMatrix in="max" values={`${ink.map(v => `${-v} 0 0 0 ${v}`).join(' ')} 0 0 0 1 0`} />
            <feBlend in2="greyness" mode="multiply" result="lift" />
            <feBlend in="SourceGraphic" in2="white" mode="difference" />
            <feComposite in2="lift" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" />
          </filter>
        )
      })}
    </svg>
  )
}
