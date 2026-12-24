import { describe, expect, it } from 'vitest'
import { tripApiUrl } from './fare-api'
import { DEFAULT_FARE_CRITERIA, type FareCriteria } from './fare-criteria'

/*
 * tripApiUrl is the single fare SWR key, shared by four surfaces: the /fare
 * route, the search sheet's route mode, the map's route overlay, and the map's
 * fare sheet. SWR dedupes across them only when the key string agrees exactly,
 * so a drift here does not fail loudly — it shows the rider two different prices
 * for one route, in the chip and in the sheet, and costs a second request.
 */

const criteriaWith = (patch: Partial<FareCriteria>): FareCriteria => ({
  ...DEFAULT_FARE_CRITERIA,
  ...patch
})

describe('tripApiUrl', () => {
  it('omits the query string entirely at the default criteria', () => {
    // The warm-cache invariant: this must stay byte-identical to the key the app
    // used before criteria existed, or every cached fare misses on deploy.
    const withDefaults = tripApiUrl('KCI-SUD', 'MRTJ-BLA', DEFAULT_FARE_CRITERIA)
    const withNoCriteria = tripApiUrl('KCI-SUD', 'MRTJ-BLA')
    expect(withDefaults).toBe(withNoCriteria)
    expect(withDefaults).not.toContain('?')
    expect(withDefaults).toContain('/_internal/trips/KCI-SUD/MRTJ-BLA')
  })

  it('appends a non-default payment method', () => {
    const url = tripApiUrl('KCI-SUD', 'MRTJ-BLA', criteriaWith({ paymentMethod: 'QRIS_TAP' }))
    expect(url).toContain('paymentMethod=QRIS_TAP')
  })

  it('appends a chosen departure as `at`, and keys distinctly per slot', () => {
    // Far enough ahead to stay in the future whenever this suite runs: a past
    // instant is reset to 'now' by design, which would make this pass vacuously.
    const early = tripApiUrl('KCI-SUD', 'MRTJ-BLA', criteriaWith({ fareTime: '2099-01-05T08:00:00+07:00' }))
    const later = tripApiUrl('KCI-SUD', 'MRTJ-BLA', criteriaWith({ fareTime: '2099-01-05T08:40:00+07:00' }))
    expect(early).toContain('at=')
    expect(later).toContain('at=')
    expect(early).not.toBe(later)
  })

  it('leaves the operator criterion out of the key', () => {
    // It decides which stations the picker offers, not how a pair is priced —
    // including it would split the cache on a purely local UI filter.
    const filtered = tripApiUrl('KCI-SUD', 'MRTJ-BLA', criteriaWith({ operator: 'KCI' }))
    expect(filtered).toBe(tripApiUrl('KCI-SUD', 'MRTJ-BLA', DEFAULT_FARE_CRITERIA))
  })

  it('returns null when an endpoint is missing or the pair is degenerate', () => {
    expect(tripApiUrl(null, 'MRTJ-BLA')).toBeNull()
    expect(tripApiUrl('KCI-SUD', null)).toBeNull()
    expect(tripApiUrl(undefined, undefined)).toBeNull()
    expect(tripApiUrl('', 'MRTJ-BLA')).toBeNull()
    // The API would answer SAME_STATION anyway.
    expect(tripApiUrl('KCI-SUD', 'KCI-SUD')).toBeNull()
  })

  // The one param that reaches the router and changes the answer, so it must
  // reach the key too — see fareQueryParams.
  it('carries modes when the rider asked for rail only', () => {
    const rail = tripApiUrl('KCI-SUD', 'MRTJ-BLA', { ...DEFAULT_FARE_CRITERIA, modes: 'rail' })
    expect(rail).toContain('modes=rail')
    expect(rail).not.toBe(tripApiUrl('KCI-SUD', 'MRTJ-BLA', DEFAULT_FARE_CRITERIA))
  })
})
