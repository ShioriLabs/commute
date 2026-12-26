import { describe, expect, it } from 'vitest'
import { enumerateSharedSets, linesRunning, sharedKey } from '../scripts/observedHeadways/shared'
import { SHARED_CV, SHARED_CV_BLOCKS } from './headways.shared'

// Check that every key matches a set the search can ask for.
describe('headways.shared', () => {
  const known = new Set((['WD', 'WE'] as const).flatMap(dayType =>
    enumerateSharedSets().map(s => `${dayType}:${sharedKey(s.stop, s.next, linesRunning(dayType, s.lines))}`)))
  const parse = (key: string) => {
    const [dayType, block] = key.split(':') as [string, string]
    return { dayType, block, set: key.slice(dayType.length + block.length + 2) }
  }

  it('has a finite, positive CV in every cell', () => {
    for (const cv of Object.values(SHARED_CV)) {
      expect(Number.isFinite(cv)).toBe(true)
      expect(cv).toBeGreaterThan(0)
    }
  })

  it('keys every cell by a day type, a block and a set the topology still has', () => {
    const stale: string[] = []
    for (const key of Object.keys(SHARED_CV)) {
      const { dayType, block, set } = parse(key)
      expect(['WD', 'WE']).toContain(dayType)
      expect(Number.isInteger(Number(block)) && Number(block) >= 0 && Number(block) < SHARED_CV_BLOCKS.length).toBe(true)
      if (!known.has(`${dayType}:${set}`)) stale.push(set)
    }
    // A changed topology needs a refit. Name the stale sets.
    expect([...new Set(stale)]).toEqual([])
  })
})
