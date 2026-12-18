import { describe, expect, it } from 'vitest'
import { buildLineMembershipCount } from 'utils/directions'
import { getAirportFare } from './airportFares'

describe('Bogor on KA Bandara (GAPEKA 2026)', () => {
  it('prices Bogor <-> Bandara at the promotional Rp85.000, both ways', () => {
    expect(getAirportFare('BOO', 'BST')).toBe(85000)
    expect(getAirportFare('BST', 'BOO')).toBe(85000)
  })

  it('prices Depok Baru <-> Bandara at the assumed Rp85.000 until KCI publishes one', () => {
    expect(getAirportFare('DPB', 'BST')).toBe(85000)
    expect(getAirportFare('BST', 'DPB')).toBe(85000)
  })

  it('does not make Bogor or Depok Baru read as interchanges', () => {
    const membership = buildLineMembershipCount('KCI')
    expect(membership.get('DPB')).toBe(1)
    expect(membership.get('BOO')).toBe(1)
    expect(membership.get('MRI')).toBeGreaterThan(1)
  })
})
