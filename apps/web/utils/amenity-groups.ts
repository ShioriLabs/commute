import { AMENITY_TYPES, type AmenityType } from '@commute/constants'

/*
 * Facilities folded for display: a toilet and an accessible toilet are one
 * toilet, and an escalator in the public area and one in the paid area are one
 * escalator. The tile names the facility once and lists what each variant adds
 * underneath.
 *
 * Display only. The API and every other reader keep the flat list; this just
 * decides how the station page draws it.
 *
 * Only what is recorded is listed. A lift present only in the paid area shows
 * "Area berbayar" and nothing more: a missing amenity means unknown, not
 * absent, so the tile never claims the other side has none.
 */

export interface AmenityVariant {
  // "Aksesibel", "Area umum", "Area berbayar"; null for the plain variant.
  label: string | null
  // Signs the label with the wheelchair mark.
  accessible: boolean
  // The record's own qualifier ("Pintu Dr. Saharjo"), kept with its variant.
  text: string | null
}

export interface AmenityGroup {
  key: string
  name: string
  // Whose icon the tile shows: the plain variant's, so a merged toilet is
  // drawn as a toilet rather than as the accessible one.
  iconType: AmenityType
  variants: AmenityVariant[]
}

interface Fold {
  key: string
  name: string
  iconType: AmenityType
  label: string | null
  accessible: boolean
  // Position among the group's variants.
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

/** Groups in the order their first member appears; variants in fixed order. */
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
    // Insert by order so "Area umum" leads whatever order the data lists them.
    const at = group.orders.findIndex(order => order > fold.order)
    const index = at === -1 ? group.orders.length : at
    group.orders.splice(index, 0, fold.order)
    group.variants.splice(index, 0, { label: fold.label, accessible: fold.accessible, text: amenity.text || null })
  }

  return pairRows([...groups.values()].map(({ key, name, iconType, variants }) => ({ key, name, iconType, variants })))
}

/*
 * Related facilities share a row of the two-column grid: a rider looking for a
 * toilet with a baby is looking for the nursing room too, and someone avoiding
 * stairs reads escalator and lift together. Sharing a row also evens their
 * heights, since both of a pair tend to carry the same kind of detail.
 *
 * A row only holds if the pair starts in the left column, so complete pairs
 * lead and everything else follows in data order. A pair with one half
 * missing is not a pair: that half joins the rest rather than sitting beside
 * an empty cell.
 */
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
