import { describe, expect, it } from 'vitest'
import { isClosed, type ClosedOutcome, type JourneyOutcome } from 'utils/journey-endpoint'

describe('isClosed', () => {
  const closed: ClosedOutcome = { outcome: 'CLOSED', nextServiceAt: '2026-09-06T05:00:00+07:00' }

  it('recognises a closed outcome', () => {
    expect(isClosed(closed)).toBe(true)
  })

  // A body is 200, null is NO_ROUTE, CLOSED is "come back later". Never confuse them.
  it('does not mistake a real body or a no-route for closed', () => {
    expect(isClosed(null)).toBe(false)
    expect(isClosed({ journeys: [] } as unknown as JourneyOutcome<object>)).toBe(false)
    expect(isClosed({ outcome: 'OK' } as unknown as JourneyOutcome<object>)).toBe(false)
  })
})
