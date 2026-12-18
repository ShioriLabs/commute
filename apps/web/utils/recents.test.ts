import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearHistory, mergeHistory, readRecentRoutes, readRecents, recordRecent, recordRecentRoute } from './recents'

// Drop the timestamps, for asserting order and content alone.
const bare = <T extends { at?: number }>(items: T[]) => items.map((item) => {
  const rest = { ...item }
  delete rest.at
  return rest
})

let store: Map<string, string>

beforeEach(() => {
  store = new Map()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v) }
  } as Partial<Storage> as Storage)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('recent routes', () => {
  it('records newest first, de-duplicated, and directional', () => {
    recordRecentRoute({ from: 'A', to: 'B' })
    recordRecentRoute({ from: 'B', to: 'A' })
    recordRecentRoute({ from: 'A', to: 'B' })
    expect(bare(readRecentRoutes())).toEqual([{ from: 'A', to: 'B' }, { from: 'B', to: 'A' }])
  })

  it('caps the list without touching station recents', () => {
    recordRecent({ type: 'STATION', id: 'KCI-MRI' })
    for (let i = 0; i < 10; i++) recordRecentRoute({ from: `S${i}`, to: 'X' })
    expect(readRecentRoutes()).toHaveLength(5)
    expect(bare(readRecentRoutes())[0]).toEqual({ from: 'S9', to: 'X' })
    expect(bare(readRecents())).toEqual([{ type: 'STATION', id: 'KCI-MRI' }])
  })

  it('reads corrupt values as empty and drops malformed entries', () => {
    store.set('recent-routes', '{bad')
    expect(readRecentRoutes()).toEqual([])
    store.set('recent-routes', '[{"from":"A"},{"from":"A","to":"B"},3]')
    expect(readRecentRoutes()).toEqual([{ from: 'A', to: 'B' }])
  })
})

describe('history', () => {
  it('stamps new entries', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1000)
    recordRecent({ type: 'STATION', id: 'KCI-MRI' })
    recordRecentRoute({ from: 'A', to: 'B' })
    expect(readRecents()[0]?.at).toBe(1000)
    expect(readRecentRoutes()[0]?.at).toBe(1000)
    vi.restoreAllMocks()
  })

  it('interleaves stations and routes newest first', () => {
    const merged = mergeHistory(
      [{ type: 'STATION', id: 'S1', at: 30 }, { type: 'HUB', id: 'H1', at: 10 }],
      [{ from: 'A', to: 'B', at: 20 }]
    )
    expect(merged.map(item => (item.kind === 'place' ? item.entry.id : `${item.route.from}>${item.route.to}`)))
      .toEqual(['S1', 'A>B', 'H1'])
  })

  it('puts legacy unstamped entries last, stations before routes', () => {
    const merged = mergeHistory(
      [{ type: 'STATION', id: 'OLD' }, { type: 'STATION', id: 'NEW', at: 5 }],
      [{ from: 'X', to: 'Y' }, { from: 'A', to: 'B', at: 1 }]
    )
    expect(merged.map(item => (item.kind === 'place' ? item.entry.id : `${item.route.from}>${item.route.to}`)))
      .toEqual(['NEW', 'A>B', 'OLD', 'X>Y'])
  })

  it('still reads legacy string station entries', () => {
    store.set('recently-searched', '["KCI-MRI"]')
    expect(readRecents()).toEqual([{ type: 'STATION', id: 'KCI-MRI' }])
  })

  it('clears both lists at once', () => {
    recordRecent({ type: 'STATION', id: 'KCI-MRI' })
    recordRecentRoute({ from: 'A', to: 'B' })
    clearHistory()
    expect(readRecents()).toEqual([])
    expect(readRecentRoutes()).toEqual([])
  })
})
