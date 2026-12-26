import { describe, expect, it } from 'vitest'
import { tripApiUrl } from './fare-api'
import { DEFAULT_FARE_CRITERIA, type FareCriteria } from './fare-criteria'

// Every page must use the same key, or two prices show for one route.

const criteriaWith = (patch: Partial<FareCriteria>): FareCriteria => ({
  ...DEFAULT_FARE_CRITERIA,
  ...patch
})

describe('tripApiUrl', () => {
  it('omits the query string entirely at the default criteria', () => {
    // The key without criteria must never change.
    const withDefaults = tripApiUrl('KCI-SUD', 'MRTJ-BLA', DEFAULT_FARE_CRITERIA)
    const withNoCriteria = tripApiUrl('KCI-SUD', 'MRTJ-BLA')
    expect(withDefaults).toBe(withNoCriteria)
    expect(withDefaults).not.toContain('?')
    expect(withDefaults).toContain('/_internal/otw/KCI-SUD/MRTJ-BLA')
  })

  it('appends a non-default payment method', () => {
    const url = tripApiUrl('KCI-SUD', 'MRTJ-BLA', criteriaWith({ paymentMethod: 'QRIS_TAP' }))
    expect(url).toContain('paymentMethod=QRIS_TAP')
  })

  it('appends a chosen departure as `at`, and keys distinctly per slot', () => {
    // Far ahead, since a past time becomes 'now'.
    const early = tripApiUrl('KCI-SUD', 'MRTJ-BLA', criteriaWith({ fareTime: '2099-01-05T08:00:00+07:00' }))
    const later = tripApiUrl('KCI-SUD', 'MRTJ-BLA', criteriaWith({ fareTime: '2099-01-05T08:40:00+07:00' }))
    expect(early).toContain('at=')
    expect(later).toContain('at=')
    expect(early).not.toBe(later)
  })

  it('leaves the operator criterion out of the key', () => {
    // It only limits the picker.
    const filtered = tripApiUrl('KCI-SUD', 'MRTJ-BLA', criteriaWith({ operator: 'KCI' }))
    expect(filtered).toBe(tripApiUrl('KCI-SUD', 'MRTJ-BLA', DEFAULT_FARE_CRITERIA))
  })

  it('returns null when an endpoint is missing or the pair is degenerate', () => {
    expect(tripApiUrl(null, 'MRTJ-BLA')).toBeNull()
    expect(tripApiUrl('KCI-SUD', null)).toBeNull()
    expect(tripApiUrl(undefined, undefined)).toBeNull()
    expect(tripApiUrl('', 'MRTJ-BLA')).toBeNull()
    // The API refuses it anyway.
    expect(tripApiUrl('KCI-SUD', 'KCI-SUD')).toBeNull()
  })

  // It changes the answer.
  it('carries modes when the rider asked for rail only', () => {
    const rail = tripApiUrl('KCI-SUD', 'MRTJ-BLA', { ...DEFAULT_FARE_CRITERIA, modes: 'rail' })
    expect(rail).toContain('modes=rail')
    expect(rail).not.toBe(tripApiUrl('KCI-SUD', 'MRTJ-BLA', DEFAULT_FARE_CRITERIA))
  })
})
