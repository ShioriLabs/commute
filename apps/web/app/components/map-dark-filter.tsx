import { MAP_LOOKS } from '~/lib/map-dark'

const grey = (row: string) => `${row} ${row} ${row} 0 0 0 1 0`

/*
 * mapInk (lib/map-dark.ts) for the map drawn as <img>: the home card and the open/close morphs.
 * p - m(1 - paper) + ink(1 - max), m being how white the pixel is. Skips the hue lift, so navy lines
 * come out paler than on the canvas. Differences rather than arithmetic, which would lose the alpha.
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
            <feBlend in2="b" mode="darken" />
            <feColorMatrix values={`${paper.map((v, i) => [0, 1, 2].map(j => j === i ? (1 - v) / 0.75 : 0).join(' ') + ` 0 ${-(1 - v) / 3}`).join(' ')} 0 0 0 1 0`} result="white" />
            <feBlend in="r" in2="g" mode="lighten" />
            <feBlend in2="b" mode="lighten" />
            <feColorMatrix values={`${ink.map(v => `${-v} 0 0 0 ${v}`).join(' ')} 0 0 0 1 0`} result="lift" />
            <feBlend in="SourceGraphic" in2="white" mode="difference" />
            <feComposite in2="lift" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" />
          </filter>
        )
      })}
    </svg>
  )
}
