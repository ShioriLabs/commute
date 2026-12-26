import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** Mocked, so storage can also fail. */
const mocks = vi.hoisted(() => ({
  getAllKeys: vi.fn(),
  get: vi.fn(),
  set: vi.fn(),
  del: vi.fn(),
  createStore: vi.fn((name: string) => ({ name }))
}))

vi.mock('idb-keyval', () => ({
  createStore: mocks.createStore,
  keys: mocks.getAllKeys,
  get: mocks.get,
  set: mocks.set,
  del: mocks.del
}))

const { idbCacheProvider } = await import('./idb-cache-provider')

beforeEach(() => {
  vi.clearAllMocks()
  mocks.getAllKeys.mockResolvedValue([])
  mocks.get.mockResolvedValue(undefined)
})

describe('idbCacheProvider hydrate', () => {
  it('loads persisted entries into the in-memory map', async () => {
    mocks.getAllKeys.mockResolvedValue(['/stations/A'])
    mocks.get.mockResolvedValue({ name: 'A' })

    const provider = idbCacheProvider()
    await provider.hydrate()

    expect(provider.get('/stations/A')).toEqual({ name: 'A' })
  })

  // Never reject, or the watchdog thinks the app failed.
  it('resolves rather than rejecting when the key listing fails', async () => {
    mocks.getAllKeys.mockRejectedValue(new Error('storage disabled'))

    const provider = idbCacheProvider()

    await expect(provider.hydrate()).resolves.toBeUndefined()
  })

  it('keeps hydrating when a single entry is unreadable', async () => {
    mocks.getAllKeys.mockResolvedValue(['broken', '/stations/B'])
    mocks.get.mockImplementation(async (key: string) => {
      if (key === 'broken') throw new Error('unreadable')
      return { name: 'B' }
    })

    const provider = idbCacheProvider()
    await expect(provider.hydrate()).resolves.toBeUndefined()

    expect(provider.get('broken')).toBeUndefined()
    expect(provider.get('/stations/B')).toEqual({ name: 'B' })
  })

  // The stored copy is older.
  it('never overwrites an entry SWR already populated', async () => {
    mocks.getAllKeys.mockResolvedValue(['/stations/C'])
    mocks.get.mockResolvedValue({ name: 'stale' })

    const provider = idbCacheProvider()
    provider.set('/stations/C', { name: 'fresh' })
    await provider.hydrate()

    expect(provider.get('/stations/C')).toEqual({ name: 'fresh' })
  })
})

describe('retired databases', () => {
  const deleteDatabase = vi.fn()
  beforeEach(() => vi.stubGlobal('indexedDB', { deleteDatabase }))
  afterEach(() => vi.unstubAllGlobals())

  it('drops the old store and reads only the current one', async () => {
    await idbCacheProvider().hydrate()

    expect(deleteDatabase.mock.calls).toEqual([['swr-db']])
    expect(mocks.getAllKeys.mock.calls).toEqual([[{ name: 'swr-db-v2' }]])
  })

  it('still hydrates when the delete throws', async () => {
    deleteDatabase.mockImplementationOnce(() => {
      throw new Error('storage disabled')
    })
    mocks.getAllKeys.mockResolvedValue(['/stations/A'])
    mocks.get.mockResolvedValue({ name: 'A' })

    const provider = idbCacheProvider()
    await expect(provider.hydrate()).resolves.toBeUndefined()

    expect(provider.get('/stations/A')).toEqual({ name: 'A' })
  })

  it('still hydrates without indexedDB', async () => {
    vi.stubGlobal('indexedDB', undefined)

    await expect(idbCacheProvider().hydrate()).resolves.toBeUndefined()
  })
})
