import { AMENITY_TYPES, type AmenityType } from '@commute/constants'

// Group facilities for display: one tile per facility, its variants below. List only what is
// recorded; missing means unknown, never absent.

export interface AmenityVariant {
  /** Null for the plain one. */
  label: string | null
  /** Adds the wheelchair mark. */
  accessible: boolean
  /** The record's own detail ("Pintu Dr. Saharjo"). */
  text: string | null
}

export interface AmenityGroup {
  key: string
  name: string
  /** The plain variant's icon. */
  iconType: AmenityType
  variants: AmenityVariant[]
}

interface Fold {
  key: string
  name: string
  iconType: AmenityType
  label: string | null
  accessible: boolean
  /** Within the group. */
  order: number
}

const FOLDS: Partial<Record<AmenityType, Fold>> = {
  TOILET: { key: 'TOILET', name: 'Toilet', iconType: 'TOILET', label: null, accessible: false, order: 0 },
  TOILET_ACCESSIBLE: { key: 'TOILET', name: 'Toilet', iconType: 'TOILET', label: 'Aksesibel', accessible: true, order: 1 },
  ESCALATOR_UNPAID: { key: 'ESCALATOR', name: 'Eskalator', iconType: 'ESCALATOR_UNPAID', label: 'Area umum', accessible: false, order: 0 },
  ESCALATOR_PAID: { key: 'ESCALATOR', name: 'Eskalator', iconType: 'ESCALATOR_UNPAID', label: 'Area berbayar', accessible: false, order: 1 },
  ELEVATOR_UNPAID: { key: 'ELEVATOR', name: 'Lift', iconType: 'ELEVATOR_UNPAID', label: 'Area umum', accessible: false, order: 0 },
  ELEVATOR_PAID: { key: 'ELEVATOR', name: 'Lift', iconType: 'ELEVATOR_UNPAID', label: 'Area berbayar', accessible: false, order: 1 }
}

/** Groups in data order, variants in a fixed one. */
export function groupAmenities(amenities: readonly { type: AmenityType, text?: string }[]): AmenityGroup[] {
  const groups = new Map<string, AmenityGroup & { orders: number[] }>()

  for (const amenity of amenities) {
    const fold = FOLDS[amenity.type] ?? {
      key: amenity.type,
      name: AMENITY_TYPES[amenity.type],
      iconType: amenity.type,
      label: null,
      accessible: false,
      order: 0
    }
    let group = groups.get(fold.key)
    if (!group) {
      group = { key: fold.key, name: fold.name, iconType: fold.iconType, variants: [], orders: [] }
      groups.set(fold.key, group)
    }
    /** "Area umum" always comes first. */
    const at = group.orders.findIndex(order => order > fold.order)
    const index = at === -1 ? group.orders.length : at
    group.orders.splice(index, 0, fold.order)
    group.variants.splice(index, 0, { label: fold.label, accessible: fold.accessible, text: amenity.text || null })
  }

  return pairRows([...groups.values()].map(({ key, name, iconType, variants }) => ({ key, name, iconType, variants })))
}

/** Pairs that share a row. Complete ones go first, or a pair would split over two rows. */
const ROW_PAIRS: [string, string][] = [
  ['TOILET', 'NURSING_ROOM'],
  ['ESCALATOR', 'ELEVATOR']
]

function pairRows(groups: AmenityGroup[]): AmenityGroup[] {
  const byKey = new Map(groups.map(group => [group.key, group]))
  const lead: AmenityGroup[] = []
  for (const [left, right] of ROW_PAIRS) {
    const a = byKey.get(left)
    const b = byKey.get(right)
    if (a && b) lead.push(a, b)
  }
  const placed = new Set(lead.map(group => group.key))
  return [...lead, ...groups.filter(group => !placed.has(group.key))]
}
