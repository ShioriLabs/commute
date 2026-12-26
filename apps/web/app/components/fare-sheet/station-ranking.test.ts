import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PickableStation } from './pickable-station'
import {
  NO_QUERY_ROWS,
  quickPickStations,
  readRecentPicks,
  RECENT_PICKS_KEY,
  RECENT_PICKS_MAX,
  recordRecentPick,
  rankStations,
  topByPopularity
} from './station-ranking'

// The ranking both pickers share.

const station = (
  id: string,
  name: string,
  keywords: string[],
  score?: number
): PickableStation => ({
  id,
  name,
  operator: 'KCI',
  lines: [],
  sortedLines: [],
  keywords,
  score
} as unknown as PickableStation)

const stations: PickableStation[] = [
  station('KCI-MRI', 'Manggarai', ['manggarai', 'mri'], 95),
  station('MRTJ-BHI', 'Bundaran HI', ['bundaran hi', 'bhi'], 90),
  station('KCI-SUDB', 'BNI City', ['bni city', 'sudirman baru', 'sudb'], 70),
  station('KCI-THB', 'Tanah Abang', ['tanah abang', 'thb'], 60),
  station('KCI-JNG', 'Jatinegara', ['jatinegara', 'jng'], 40)
]

describe('rankStations', () => {
  it('falls back to the popular head for a query under two characters', () => {
    // One letter is just popularity.
    expect(rankStations(stations, 'm').map(s => s.id))
      .toEqual(topByPopularity(stations, NO_QUERY_ROWS).map(s => s.id))
    expect(rankStations(stations, '')[0].id).toBe('KCI-MRI')
  })

  it('finds a station by its name', () => {
    expect(rankStations(stations, 'manggarai')[0].id).toBe('KCI-MRI')
  })

  it('finds a station by an alias the operator uses', () => {
    // Only the operator's own spelling has it.
    expect(rankStations(stations, 'sudirman baru')[0].id).toBe('KCI-SUDB')
  })

  it('is case-insensitive', () => {
    expect(rankStations(stations, 'MANGGARAI')[0].id).toBe('KCI-MRI')
  })

  it('tolerates a typo', () => {
    // Typos must still match.
    expect(rankStations(stations, 'manggarei')[0].id).toBe('KCI-MRI')
  })

  it('drops stations nothing like the query', () => {
    expect(rankStations(stations, 'jatinegara').map(s => s.id)).not.toContain('MRTJ-BHI')
  })

  it('returns nothing for a query that matches no station', () => {
    expect(rankStations(stations, 'zzzzzzzz')).toEqual([])
  })
})

describe('topByPopularity', () => {
  it('orders by score, most popular first', () => {
    expect(topByPopularity(stations, 3).map(s => s.id))
      .toEqual(['KCI-MRI', 'MRTJ-BHI', 'KCI-SUDB'])
  })

  it('returns nothing for a non-positive limit', () => {
    expect(topByPopularity(stations, 0)).toEqual([])
  })

  it('breaks score ties by name', () => {
    const tied = [station('B', 'Bravo', ['bravo'], 50), station('A', 'Alpha', ['alpha'], 50)]
    expect(topByPopularity(tied, 2).map(s => s.name)).toEqual(['Alpha', 'Bravo'])
  })

  it('treats a missing score as zero rather than dropping the station', () => {
    const withUnscored = [...stations, station('KCI-NEW', 'Baru', ['baru'])]
    expect(topByPopularity(withUnscored, 99)).toHaveLength(withUnscored.length)
  })
})

describe('quickPickStations', () => {
  it('puts recent picks first', () => {
    expect(quickPickStations(stations, ['KCI-JNG'])[0].id).toBe('KCI-JNG')
  })

  it('pads with popular stations when recents are short', () => {
    const picks = quickPickStations(stations, ['KCI-JNG'])
    expect(picks).toHaveLength(RECENT_PICKS_MAX)
    expect(picks.slice(1).map(s => s.id)).toEqual(['KCI-MRI', 'MRTJ-BHI', 'KCI-SUDB'])
  })

  it('never repeats a station that is both recent and popular', () => {
    const picks = quickPickStations(stations, ['KCI-MRI'])
    expect(new Set(picks.map(s => s.id)).size).toBe(picks.length)
  })

  it('ignores a recent id that is no longer pickable', () => {
    // A recent station can be gone.
    const picks = quickPickStations(stations, ['KCI-GONE', 'KCI-JNG'])
    expect(picks.map(s => s.id)).not.toContain('KCI-GONE')
    expect(picks[0].id).toBe('KCI-JNG')
  })

  it('falls back to pure popularity with no recents', () => {
    expect(quickPickStations(stations, []).map(s => s.id))
      .toEqual(['KCI-MRI', 'MRTJ-BHI', 'KCI-SUDB', 'KCI-THB'])
  })

  it('caps at RECENT_PICKS_MAX even with many recents', () => {
    expect(quickPickStations(stations, stations.map(s => s.id))).toHaveLength(RECENT_PICKS_MAX)
  })
})

// Both pickers share it. Stubbed, to test storage that fails.
describe('recent picks storage', () => {
  const withStore = (initial?: string) => {
    const store = new Map<string, string>()
    if (initial !== undefined) store.set(RECENT_PICKS_KEY, initial)
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v)
    })
    return store
  }

  afterEach(() => vi.unstubAllGlobals())

  it('reads back what was written', () => {
    withStore(JSON.stringify(['KCI-MRI', 'MRTJ-BLA']))
    expect(readRecentPicks()).toEqual(['KCI-MRI', 'MRTJ-BLA'])
  })

  it('is empty on a first visit', () => {
    withStore()
    expect(readRecentPicks()).toEqual([])
  })

  it('survives a corrupt entry', () => {
    withStore('{not json')
    expect(readRecentPicks()).toEqual([])
  })

  // These are looked up by id.
  it('drops anything that is not a station id', () => {
    withStore(JSON.stringify(['KCI-MRI', 42, null, { id: 'x' }]))
    expect(readRecentPicks()).toEqual(['KCI-MRI'])
  })

  it('ignores a stored value that is not a list', () => {
    withStore(JSON.stringify({ 'KCI-MRI': true }))
    expect(readRecentPicks()).toEqual([])
  })

  it('puts the newest pick first and writes it through', () => {
    const store = withStore(JSON.stringify(['KCI-MRI']))
    expect(recordRecentPick('MRTJ-BLA', ['KCI-MRI'])).toEqual(['MRTJ-BLA', 'KCI-MRI'])
    expect(JSON.parse(store.get(RECENT_PICKS_KEY)!)).toEqual(['MRTJ-BLA', 'KCI-MRI'])
  })

  // Moves to the front.
  it('does not repeat a station already remembered', () => {
    expect(recordRecentPick('KCI-MRI', ['MRTJ-BLA', 'KCI-MRI'])).toEqual(['KCI-MRI', 'MRTJ-BLA'])
  })

  it('keeps the list capped', () => {
    const full = Array.from({ length: RECENT_PICKS_MAX }, (_, i) => `S-${i}`)
    expect(recordRecentPick('NEW', full)).toHaveLength(RECENT_PICKS_MAX)
    expect(recordRecentPick('NEW', full)[0]).toBe('NEW')
  })

  // Still picked, just not remembered.
  it('still answers when the browser refuses to store', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => { throw new Error('QuotaExceededError') }
    })
    expect(recordRecentPick('KCI-MRI', [])).toEqual(['KCI-MRI'])
  })
})
