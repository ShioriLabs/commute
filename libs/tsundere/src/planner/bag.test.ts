import { describe, expect, it } from 'vitest'
import { Bag } from './bag'
import type { Criteria } from './criteria'

const criteria = (over: Partial<Criteria> = {}): Criteria => ({
  boardings: 1,
  rideDistanceM: 5000,
  walkDistanceM: 200,
  concourseWalkM: 0,
  walks: 0,
  waitS: 300,
  fare: 3500,
  ...over
})

const label = (over: Partial<Criteria> = {}, incomingLine: string | null = 'C', trace = '') => ({
  criteria: criteria(over),
  incomingLine,
  trace
})

describe('Bag', () => {
  it('keeps the first label it is offered', () => {
    const bag = new Bag<string>({ maxSize: 8 })
    expect(bag.insert(label())).toBe(true)
    expect(bag.size).toBe(1)
  })

  it('rejects a label dominated by one already held', () => {
    const bag = new Bag<string>({ maxSize: 8 })
    bag.insert(label({ boardings: 1 }))
    expect(bag.insert(label({ boardings: 2 }))).toBe(false)
    expect(bag.size).toBe(1)
  })

  it('evicts labels the newcomer dominates', () => {
    const bag = new Bag<string>({ maxSize: 8 })
    bag.insert(label({ boardings: 2 }))
    expect(bag.insert(label({ boardings: 1 }))).toBe(true)
    expect(bag.size).toBe(1)
    expect(bag.labels()[0]!.criteria.boardings).toBe(1)
  })

  it('keeps both sides of a genuine tradeoff', () => {
    const bag = new Bag<string>({ maxSize: 8 })
    bag.insert(label({ boardings: 1, walkDistanceM: 900 }))
    bag.insert(label({ boardings: 2, walkDistanceM: 100 }))
    // One walks less, the other changes less.
    expect(bag.size).toBe(2)
  })

  // The onward line-change cost differs, so these are two states.
  it('keeps equal-cost labels that arrived on different lines', () => {
    const bag = new Bag<string>({ maxSize: 8 })
    expect(bag.insert(label({}, 'C'))).toBe(true)
    expect(bag.insert(label({}, 'M'))).toBe(true)
    expect(bag.size).toBe(2)
  })

  it('rejects an exact duplicate that arrived on the same line', () => {
    const bag = new Bag<string>({ maxSize: 8 })
    bag.insert(label({}, 'C'))
    expect(bag.insert(label({}, 'C'))).toBe(false)
    expect(bag.size).toBe(1)
  })

  // TJ 6 beat 6V to Warung Buncit by 360m and deleted the only line on to Pasar Santa.
  it('does not let a label dominate one that arrived on a different line', () => {
    const bag = new Bag<string>({ maxSize: 8 })
    bag.insert(label({ rideDistanceM: 5679 }, '6', 'six'))
    expect(bag.insert(label({ rideDistanceM: 6039 }, '6V', 'sixV'))).toBe(true)
    expect(bag.labels().map(l => l.trace)).toEqual(['six', 'sixV'])
  })

  it('still evicts a worse label that arrived on the same line', () => {
    const bag = new Bag<string>({ maxSize: 8 })
    bag.insert(label({ rideDistanceM: 6039 }, '6V', 'long'))
    expect(bag.insert(label({ rideDistanceM: 5679 }, '6V', 'short'))).toBe(true)
    expect(bag.labels().map(l => l.trace)).toEqual(['short'])
  })

  // The journey is over, so the line no longer matters.
  describe('comparesAcrossLines', () => {
    it('compares labels from different lines against each other', () => {
      const bag = new Bag<string>({ maxSize: 8, comparesAcrossLines: true })
      bag.insert(label({ rideDistanceM: 5679 }, '6', 'six'))
      expect(bag.insert(label({ rideDistanceM: 6039 }, '6V', 'sixV'))).toBe(false)
      expect(bag.labels().map(l => l.trace)).toEqual(['six'])
    })

    it('drops an equal-cost journey that only differs by the line it arrived on', () => {
      const bag = new Bag<string>({ maxSize: 8, comparesAcrossLines: true })
      bag.insert(label({}, 'C', 'first'))
      expect(bag.insert(label({}, 'M', 'second'))).toBe(false)
      expect(bag.size).toBe(1)
    })
  })

  describe('size cap', () => {
    it('never grows past maxSize', () => {
      const bag = new Bag<string>({ maxSize: 3 })
      // Each trades walking for waiting.
      for (let i = 0; i < 10; i++) {
        bag.insert(label({ walkDistanceM: i * 200, waitS: (10 - i) * 120 }, `L${i}`))
      }
      expect(bag.size).toBeLessThanOrEqual(3)
    })

    it('evicts the worst-ranked label, keeping the best', () => {
      const bag = new Bag<string>({ maxSize: 2 })
      bag.insert(label({ walkDistanceM: 0, waitS: 1200 }, 'A', 'slow'))
      bag.insert(label({ walkDistanceM: 2000, waitS: 0 }, 'B', 'walky'))
      // Better on the weighted sum; neither dominates it.
      bag.insert(label({ walkDistanceM: 100, waitS: 60 }, 'C', 'good'))

      expect(bag.size).toBe(2)
      expect(bag.labels().map(l => l.trace)).toContain('good')
    })

    it('spares a line\'s only label and evicts the next-worst instead', () => {
      const bag = new Bag<string>({ maxSize: 2 })
      // Two on line A, the second the worst in the bag.
      bag.insert(label({ walkDistanceM: 0, waitS: 0 }, 'A', 'a-good'))
      bag.insert(label({ walkDistanceM: 300, waitS: 600 }, 'A', 'a-bad'))
      // B's only label, and worse still. Eviction must spare it.
      bag.insert(label({ walkDistanceM: 900, waitS: 900 }, 'B', 'b-only'))

      expect(bag.size).toBe(2)
      expect(bag.labels().map(l => l.trace).sort()).toEqual(['a-good', 'b-only'])
    })

    it('falls back to the global worst when every label is alone on its line', () => {
      const bag = new Bag<string>({ maxSize: 2 })
      bag.insert(label({ walkDistanceM: 0, waitS: 0 }, 'A', 'best'))
      bag.insert(label({ walkDistanceM: 300, waitS: 300 }, 'B', 'middle'))
      // Every label is its line's last, so the worst goes and the cap holds.
      bag.insert(label({ walkDistanceM: 9000, waitS: 900 }, 'C', 'worst'))

      expect(bag.size).toBe(2)
      expect(bag.labels().map(l => l.trace).sort()).toEqual(['best', 'middle'])
    })

    it('ignores the floor when comparing across lines', () => {
      // At the destination, an unusual line must not save a worse journey.
      const bag = new Bag<string>({ maxSize: 2, comparesAcrossLines: true })
      // Each wins an axis, so eviction decides.
      bag.insert(label({ walkDistanceM: 0, waitS: 900 }, 'A', 'a-good'))
      bag.insert(label({ walkDistanceM: 300, waitS: 0 }, 'A', 'a-bad'))
      bag.insert(label({ walkDistanceM: 9000, waitS: 60 }, 'B', 'b-only'))

      expect(bag.size).toBe(2)
      expect(bag.labels().map(l => l.trace).sort()).toEqual(['a-bad', 'a-good'])
    })

    it('reports false when the offered label is the one evicted', () => {
      const bag = new Bag<string>({ maxSize: 1 })
      bag.insert(label({ walkDistanceM: 0, waitS: 0 }, 'A', 'best'))
      // Not dominated, but ranks worst, so it goes at once and must not be expanded.
      const kept = bag.insert(label({ walkDistanceM: 9000, waitS: 0 }, 'B', 'worst'))
      expect(kept).toBe(false)
      expect(bag.labels()[0]!.trace).toBe('best')
    })
  })

  describe('isDominated', () => {
    it('is true for criteria beaten by a held label', () => {
      const bag = new Bag<string>({ maxSize: 8 })
      bag.insert(label({ boardings: 1 }))
      expect(bag.isDominated(criteria({ boardings: 3 }))).toBe(true)
    })

    it('is false for criteria nothing beats', () => {
      const bag = new Bag<string>({ maxSize: 8 })
      bag.insert(label({ boardings: 2, walkDistanceM: 1000 }))
      expect(bag.isDominated(criteria({ boardings: 2, walkDistanceM: 100 }))).toBe(false)
    })

    it('is false on an empty bag', () => {
      expect(new Bag<string>({ maxSize: 8 }).isDominated(criteria())).toBe(false)
    })
  })
})
