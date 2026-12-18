import { describe, expect, it } from 'vitest'
import { groupAmenities } from './amenity-groups'

describe('groupAmenities', () => {
  it('folds the accessible toilet into Toilet as a labelled variant', () => {
    expect(groupAmenities([{ type: 'TOILET' }, { type: 'TOILET_ACCESSIBLE' }])).toEqual([{
      key: 'TOILET',
      name: 'Toilet',
      iconType: 'TOILET',
      variants: [
        { label: null, accessible: false, text: null },
        { label: 'Aksesibel', accessible: true, text: null }
      ]
    }])
  })

  it('names a lone accessible toilet Toilet, drawn with the plain icon', () => {
    const [group] = groupAmenities([{ type: 'TOILET_ACCESSIBLE' }])
    expect(group?.name).toBe('Toilet')
    expect(group?.iconType).toBe('TOILET')
    expect(group?.variants).toEqual([{ label: 'Aksesibel', accessible: true, text: null }])
  })

  it('keeps each area with its own qualifier, public area first', () => {
    const [lift] = groupAmenities([
      { type: 'ELEVATOR_PAID' },
      { type: 'ELEVATOR_UNPAID', text: 'Pintu Dr. Saharjo' }
    ])
    expect(lift?.name).toBe('Lift')
    expect(lift?.variants).toEqual([
      { label: 'Area umum', accessible: false, text: 'Pintu Dr. Saharjo' },
      { label: 'Area berbayar', accessible: false, text: null }
    ])
  })

  it('lists only the recorded area, never implying the other is absent', () => {
    const [escalator] = groupAmenities([{ type: 'ESCALATOR_PAID' }])
    expect(escalator?.variants.map(v => v.label)).toEqual(['Area berbayar'])
  })

  it('puts toilet beside the nursing room and escalator beside the lift, left column first', () => {
    const groups = groupAmenities([
      { type: 'PRAYING_ROOM' },
      { type: 'ELEVATOR_UNPAID' },
      { type: 'NURSING_ROOM' },
      { type: 'LOCKERS' },
      { type: 'ESCALATOR_PAID' },
      { type: 'TOILET' }
    ])
    expect(groups.map(g => g.name)).toEqual(['Toilet', 'Ruang Menyusui', 'Eskalator', 'Lift', 'Mushola', 'Loker'])
  })

  it('leaves a half pair in data order instead of next to an empty cell', () => {
    const groups = groupAmenities([{ type: 'PRAYING_ROOM' }, { type: 'TOILET' }, { type: 'ESCALATOR_UNPAID' }, { type: 'ELEVATOR_PAID' }])
    expect(groups.map(g => g.name)).toEqual(['Eskalator', 'Lift', 'Mushola', 'Toilet'])
  })

  it('passes other facilities through in their first-seen order', () => {
    const groups = groupAmenities([
      { type: 'PRAYING_ROOM' },
      { type: 'ESCALATOR_UNPAID' },
      { type: 'TOILET' },
      { type: 'ESCALATOR_PAID' },
      { type: 'LOCKERS', text: 'Dekat pintu A' }
    ])
    // No complete pair here (no nursing room, no lift), so nothing is lifted.
    expect(groups.map(g => g.name)).toEqual(['Mushola', 'Eskalator', 'Toilet', 'Loker'])
    expect(groups[3]?.variants).toEqual([{ label: null, accessible: false, text: 'Dekat pintu A' }])
  })
})
