import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_FARE_CRITERIA,
  FARE_CRITERIA_KEY,
  fareQueryParams,
  parseFareCriteria,
  readFareCriteria,
  readCriteriaFromUrl,
  criteriaToPersist,
  writeFareCriteria,
  type FareCriteria
} from './fare-criteria'

// Broken storage must give the defaults.

function stubStorage(impl: Partial<Storage>) {
  vi.stubGlobal('localStorage', impl as Storage)
}

/** Far ahead, so it never expires, and on a slot. */
const FUTURE_SLOT = '2099-01-05T08:00:00.000Z'
const LATER_SLOT = '2099-01-05T08:40:00.000Z'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('parseFareCriteria', () => {
  it('returns the default when nothing is stored', () => {
    expect(parseFareCriteria(null)).toEqual(DEFAULT_FARE_CRITERIA)
    expect(parseFareCriteria('')).toEqual(DEFAULT_FARE_CRITERIA)
  })

  it('reads a fully-specified value back', () => {
    const stored = JSON.stringify({
      paymentMethod: 'QRIS_TAP', fareTime: FUTURE_SLOT, modes: 'rail', walking: 'SLOW', operator: 'KCI'
    })
    expect(parseFareCriteria(stored)).toEqual({
      paymentMethod: 'QRIS_TAP',
      fareTime: new Date(FUTURE_SLOT).toISOString(),
      // Stored before arrival times existed.
      timeMode: 'depart',
      modes: 'rail',
      walking: 'SLOW',
      operator: 'KCI'
    })
  })

  // They rank the same.
  it('reads the retired AVOID level as SLOWEST', () => {
    expect(parseFareCriteria(JSON.stringify({ walking: 'AVOID' })).walking).toBe('SLOWEST')
  })

  // One bad field must not lose the others.
  it('falls back per field, keeping the values it can still use', () => {
    const stored = JSON.stringify({
      paymentMethod: 'CASH', fareTime: FUTURE_SLOT, modes: 'monorail', walking: 'SPRINT', operator: 'KCI'
    })
    expect(parseFareCriteria(stored)).toEqual({
      paymentMethod: DEFAULT_FARE_CRITERIA.paymentMethod,
      fareTime: new Date(FUTURE_SLOT).toISOString(),
      timeMode: 'depart',
      // A bad mode means every network.
      modes: 'all',
      walking: 'AVERAGE',
      operator: 'KCI'
    })
  })

  it('falls back on an unrecognised fare time', () => {
    const stored = JSON.stringify({ paymentMethod: 'QRIS_TAP', fareTime: 'midnight', operator: null })
    expect(parseFareCriteria(stored).fareTime).toBe('now')
    expect(parseFareCriteria(stored).paymentMethod).toBe('QRIS_TAP')
  })

  // Yesterday's time must not come back.
  it('resets a departure the clock has already passed', () => {
    const stored = JSON.stringify({ fareTime: '2020-01-01T08:00:00+07:00' })
    expect(parseFareCriteria(stored).fareTime).toBe('now')
  })

  // A time between slots matches nothing.
  it('floors a stored departure onto the slot grid', () => {
    const offGrid = new Date(new Date(FUTURE_SLOT).getTime() + 7 * 60_000).toISOString()
    expect(parseFareCriteria(JSON.stringify({ fareTime: offGrid })).fareTime)
      .toBe(new Date(FUTURE_SLOT).toISOString())
  })

  // All valid JSON.
  it('survives malformed or wrongly-shaped JSON', () => {
    for (const raw of ['{', 'null', '[]', '"KCI"', '42', 'true']) {
      expect(parseFareCriteria(raw)).toEqual(DEFAULT_FARE_CRITERIA)
    }
  })

  it('treats a missing operator as every operator', () => {
    expect(parseFareCriteria(JSON.stringify({ paymentMethod: 'QRIS_TAP' })).operator).toBeNull()
  })
})

describe('fare criteria persistence', () => {
  it('round-trips through storage', () => {
    const store = new Map<string, string>()
    stubStorage({
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v) }
    })

    const criteria: FareCriteria = {
      ...DEFAULT_FARE_CRITERIA,
      paymentMethod: 'QRIS_TAP', fareTime: new Date(FUTURE_SLOT).toISOString(), modes: 'rail', walking: 'SLOWEST', operator: 'TJ'
    }
    writeFareCriteria(criteria)
    expect(store.has(FARE_CRITERIA_KEY)).toBe(true)
    expect(readFareCriteria()).toEqual(criteria)
  })

  it('defaults when nothing is stored', () => {
    stubStorage({ getItem: () => null, setItem: () => {} })
    expect(readFareCriteria()).toEqual(DEFAULT_FARE_CRITERIA)
  })

  it('survives storage that throws', () => {
    stubStorage({
      getItem: () => { throw new Error('denied') },
      setItem: () => { throw new Error('denied') }
    })
    expect(readFareCriteria()).toEqual(DEFAULT_FARE_CRITERIA)
    expect(() => writeFareCriteria(DEFAULT_FARE_CRITERIA)).not.toThrow()
  })
})

describe('fareQueryParams', () => {
  // Or every cached fare is lost.
  it('emits nothing at all for the defaults', () => {
    expect(fareQueryParams(DEFAULT_FARE_CRITERIA).toString()).toBe('')
  })

  it('emits a non-default payment method', () => {
    const params = fareQueryParams({ ...DEFAULT_FARE_CRITERIA, paymentMethod: 'QRIS_TAP' })
    expect(params.get('paymentMethod')).toBe('QRIS_TAP')
  })

  // The server rounds it.
  it('emits a chosen departure verbatim', () => {
    const at = fareQueryParams({ ...DEFAULT_FARE_CRITERIA, fareTime: FUTURE_SLOT }).get('at')
    expect(at).toBe(FUTURE_SLOT)
  })

  it('emits a different instant per slot', () => {
    const early = fareQueryParams({ ...DEFAULT_FARE_CRITERIA, fareTime: FUTURE_SLOT }).get('at')
    const later = fareQueryParams({ ...DEFAULT_FARE_CRITERIA, fareTime: LATER_SLOT }).get('at')
    expect(later).toBeTruthy()
    expect(later).not.toBe(early)
  })

  it('omits `at` entirely when following the clock', () => {
    expect(fareQueryParams({ ...DEFAULT_FARE_CRITERIA, fareTime: 'now' }).has('at')).toBe(false)
  })

  // It only limits the picker.
  it('never sends the operator to the fare endpoint', () => {
    const params = fareQueryParams({
      ...DEFAULT_FARE_CRITERIA, paymentMethod: 'QRIS_TAP', fareTime: FUTURE_SLOT, operator: 'KCI'
    })
    expect(params.has('operator')).toBe(false)
    expect([...params.keys()].sort()).toEqual(['at', 'paymentMethod'])
  })

  // It changes the route.
  it('sends modes only when it is not the default', () => {
    expect(fareQueryParams(DEFAULT_FARE_CRITERIA).has('modes')).toBe(false)
    expect(fareQueryParams({ ...DEFAULT_FARE_CRITERIA, modes: 'rail' }).get('modes')).toBe('rail')
  })

  // The default sends nothing.
  it('sends walking only when it is not the default', () => {
    expect(fareQueryParams(DEFAULT_FARE_CRITERIA).has('walking')).toBe(false)
    expect(fareQueryParams({ ...DEFAULT_FARE_CRITERIA, walking: 'AVERAGE' }).has('walking')).toBe(false)
    expect(fareQueryParams({ ...DEFAULT_FARE_CRITERIA, walking: 'SLOWEST' }).get('walking')).toBe('SLOWEST')
  })
})

// `operator` is read, but never written.
describe('readCriteriaFromUrl', () => {
  const read = (search: string) => readCriteriaFromUrl(new URLSearchParams(search))

  it('returns nothing for a bare URL, so storage keeps its say', () => {
    expect(read('')).toBeUndefined()
    expect(read('from=KCI-DU&to=KCI-SUD')).toBeUndefined()
  })

  it('scopes the picker from an operator-specific entry point', () => {
    expect(read('operator=TJ')).toEqual({ operator: 'TJ' })
  })

  // A bad code would empty the picker.
  it('ignores an operator that is not a real one', () => {
    expect(read('operator=NOPE')).toBeUndefined()
    expect(read('operator=')).toBeUndefined()
  })

  // It has no stations.
  it('ignores the internal placeholder operator', () => {
    expect(read('operator=NUL')).toBeUndefined()
  })

  it('reads a payment method, which is the shared-link case', () => {
    expect(read('paymentMethod=QRIS_TAP')).toEqual({ paymentMethod: 'QRIS_TAP' })
    expect(read('paymentMethod=NOPE')).toBeUndefined()
  })

  // A link can have both.
  it('reads both independently', () => {
    expect(read('operator=TJ&paymentMethod=QRIS_TAP')).toEqual({
      operator: 'TJ',
      paymentMethod: 'QRIS_TAP'
    })
  })

  // Keep the good one.
  it('keeps the good field when the other is junk', () => {
    expect(read('operator=NOPE&paymentMethod=QRIS_TAP')).toEqual({ paymentMethod: 'QRIS_TAP' })
    expect(read('operator=TJ&paymentMethod=NOPE')).toEqual({ operator: 'TJ' })
  })

  // A shared rail route must stay rail.
  it('reads modes back so a rail-only link reproduces its route', () => {
    expect(read('modes=rail')).toEqual({ modes: 'rail' })
    // There and back.
    const params = fareQueryParams({ ...DEFAULT_FARE_CRITERIA, modes: 'rail' })
    expect(read(params.toString())).toEqual({ modes: 'rail' })
  })

  it('ignores an unreadable modes value rather than narrowing the network', () => {
    expect(read('modes=monorail')).toBeUndefined()
    expect(read('modes=all')).toBeUndefined()
  })

  // A shared time must stay the same.
  it('reads a departure back so a shared link reproduces it', () => {
    expect(read(`at=${encodeURIComponent(FUTURE_SLOT)}`)).toEqual({ fareTime: FUTURE_SLOT, timeMode: 'depart' })
    // There and back.
    const params = fareQueryParams({ ...DEFAULT_FARE_CRITERIA, fareTime: FUTURE_SLOT })
    expect(read(params.toString())).toEqual({ fareTime: FUTURE_SLOT, timeMode: 'depart' })
  })

  // A time in the past becomes 'now'.
  it('ignores a departure that has already passed', () => {
    expect(read('at=2020-01-01T08%3A00%3A00%2B07%3A00')).toBeUndefined()
    expect(read('at=nonsense')).toBeUndefined()
  })

  it('reads walking back, and ignores a level it does not know', () => {
    expect(read('walking=SLOWEST')).toEqual({ walking: 'SLOWEST' })
    expect(read('walking=SPRINT')).toBeUndefined()
    // The default is never in the URL.
    expect(read('walking=AVERAGE')).toEqual({ walking: 'AVERAGE' })
  })

  // Old links keep their order.
  it('reads a retired walking=AVOID link as SLOWEST', () => {
    expect(read('walking=AVOID')).toEqual({ walking: 'SLOWEST' })
  })
})

// A link must not change the rider's own filter.
describe('criteriaToPersist', () => {
  const scoped: FareCriteria = {
    ...DEFAULT_FARE_CRITERIA, paymentMethod: 'QRIS_TAP', operator: 'TJ'
  }

  it('persists everything when no operator came from the URL', () => {
    expect(criteriaToPersist(scoped, undefined)).toEqual(scoped)
    expect(criteriaToPersist(scoped, { paymentMethod: 'QRIS_TAP' })).toEqual(scoped)
  })

  // Keep the payment method, drop the operator.
  it('drops an operator the URL supplied, keeping the rest', () => {
    // Only the operator changes.
    expect(criteriaToPersist(scoped, { operator: 'TJ' })).toEqual({
      ...scoped,
      operator: null
    })
  })

  // The rider's own choice is kept.
  it('persists an operator the rider picked over the URL one', () => {
    const overridden: FareCriteria = { ...scoped, operator: 'KCI' }
    expect(criteriaToPersist(overridden, { operator: 'TJ' })).toEqual(overridden)
  })

  // Clearing it is a choice too.
  it('persists an explicit clear made against a URL scope', () => {
    const cleared: FareCriteria = { ...scoped, operator: null }
    expect(criteriaToPersist(cleared, { operator: 'TJ' })).toEqual(cleared)
  })
})

describe('an arrival time', () => {
  const by = '2099-01-05T08:35:00.000Z'
  const arriving: FareCriteria = { ...DEFAULT_FARE_CRITERIA, fareTime: by, timeMode: 'arrive' }

  it('survives storage and a link, on five-minute steps', () => {
    expect(parseFareCriteria(JSON.stringify(arriving))).toEqual(arriving)
    const params = fareQueryParams(arriving)
    expect([...params]).toEqual([['arriveBy', by]])
    expect(readCriteriaFromUrl(params)).toEqual({ fareTime: by, timeMode: 'arrive' })
  })

  it('never sends both times', () => {
    expect([...fareQueryParams({ ...arriving, timeMode: 'depart' }).keys()]).toEqual(['at'])
  })

  it('becomes "leave now" once it passes', () => {
    const past = { ...arriving, fareTime: '2020-01-01T08:00:00.000Z' }
    expect(parseFareCriteria(JSON.stringify(past))).toEqual(DEFAULT_FARE_CRITERIA)
    expect(readCriteriaFromUrl(fareQueryParams(past))).toBeUndefined()
  })

  it('gives way to a departure in a link', () => {
    const at = '2099-01-05T08:00:00.000Z'
    expect({ ...arriving, ...readCriteriaFromUrl(new URLSearchParams({ at })) }).toMatchObject({ fareTime: at, timeMode: 'depart' })
  })

  it('means nothing with "now"', () => {
    expect(parseFareCriteria(JSON.stringify({ fareTime: 'now', timeMode: 'arrive' })).timeMode).toBe('depart')
  })
})
