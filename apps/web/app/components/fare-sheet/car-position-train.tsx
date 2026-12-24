import { useId } from 'react'
import { CarPosition } from '@commute/constants'
import { lineStroke } from 'utils/oklch'
import type { WomenOnlyCars } from './car-position'

// KAI Commuter's CLI-125 from the side, on a 240x32 grid: thirds of 78 with gaps of 3. Thirds, not
// cars: a set runs 8, 10 or 12. This is the front third; the back one is its mirror image.
const END = 'M163.5 0H227.5C232.5 0 235.5 1.4 236.9 4.3C238.5 8.7 239.7 13.8 239.9 18C240.1 22.6 239.6 26.6 238.7 30Q238.1 32 236 32H163.5Q162 32 162 30.5V1.5Q162 0 163.5 0Z'
const END_BAND = 'M162 7H230.4Q232 7 232.4 8.5L235 19.6Q235.3 20.9 234.3 21.7L233.4 22.4Q232.7 23 231.7 23H162Z'
const CAB_WINDOW = 'M227 10.5H229.2Q230.2 10.5 230.4 11.4L231.8 17.9Q232.1 19.5 230.6 19.5H227Q225.5 19.5 225.5 18V12Q225.5 10.5 227 10.5Z'

const Window = ({ x, fill }: { x: number, fill: string }) => <rect x={x - 8} y={10.5} width={16} height={9} rx={1.5} fill={fill} />

/** A train running to the right, lit where to board. */
export default function CarPositionTrain({ mask, color, womenOnly }: { mask: number, color: string, womenOnly: WomenOnlyCars | null }) {
  const clip = useId()
  const line = lineStroke(color)
  const paint = (third: number) => mask & third
    ? { body: line, band: `color-mix(in srgb, ${line} 66%, var(--color-ink))`, glass: 'rgb(255 255 255 / .92)' }
    : {
        body: `color-mix(in srgb, ${line} 34%, var(--color-paper))`,
        band: `color-mix(in srgb, ${line} 50%, var(--color-paper))`,
        glass: 'color-mix(in srgb, var(--color-paper) 72%, transparent)'
      }
  const end = (third: number) => {
    const { body, band, glass } = paint(third)
    return (
      <>
        <path d={END} fill={body} />
        <path d={END_BAND} fill={band} />
        <Window x={180} fill={glass} />
        <Window x={207} fill={glass} />
        <path d={CAB_WINDOW} fill={glass} />
        {womenOnly && womenOnly.ends & third ? <rect x={240 - 78 * womenOnly.share} y={27.5} width={78 * womenOnly.share} height={4.5} clipPath={`url(#${clip})`} className="fill-brand" /> : null}
      </>
    )
  }
  const middle = paint(CarPosition.MIDDLE)
  return (
    <svg viewBox="0 0 240 32" className="block w-full">
      <clipPath id={clip}><path d={END} /></clipPath>
      <g transform="matrix(-1 0 0 1 240 0)">{end(CarPosition.BACK)}</g>
      <rect x={81} width={78} height={32} rx={1.5} fill={middle.body} />
      <rect x={81} y={7} width={78} height={16} fill={middle.band} />
      <Window x={105} fill={middle.glass} />
      <Window x={135} fill={middle.glass} />
      {end(CarPosition.FRONT)}
    </svg>
  )
}
