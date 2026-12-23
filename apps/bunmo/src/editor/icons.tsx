import iconPolygons from '../assets/icons.json' with { type: 'json' }
import type { IconName } from '../model/types'
import { ICON } from '../scene/style'

export const ICON_LABELS: Record<IconName, string> = {
  bus: 'Bus terminal',
  train: 'Intercity rail',
  airport: 'Airport',
  ferry: 'Ferry',
  stadium: 'Stadium',
  park: 'Park',
  museum: 'Museum',
  monument: 'Monument',
  hospital: 'Hospital',
  university: 'University',
  shopping: 'Shopping',
  zoo: 'Zoo'
}

const POLYGONS = iconPolygons as unknown as Record<IconName, [number, number][][][]>

/** An icon as the map draws it. */
export function MapGlyph({ icon }: { icon: IconName }) {
  const half = ICON.size / 2
  const d = POLYGONS[icon].flat().map(ring => `M${ring.map(([x, y]) => `${(x * ICON.glyph).toFixed(1)} ${(y * ICON.glyph).toFixed(1)}`).join('L')}Z`).join('')
  return (
    <svg viewBox={`${-half} ${-half} ${ICON.size} ${ICON.size}`} className="size-8" aria-hidden>
      <rect x={-half} y={-half} width={ICON.size} height={ICON.size} rx={ICON.radius} fill={ICON.color} />
      <path d={d} fill="#fff" fillRule="evenodd" />
    </svg>
  )
}
