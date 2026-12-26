import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchSharedFare, sharedFareParams } from './shared-fare'

const ride = (line: string, from: string, to: string) => ({ type: 'RIDE', line, operator: line.split(':')[0], headsign: null, stops: [{ name: from }, { name: to }] })
const journey = (key: string, totalFare: number | null, steps: object[]) => ({ key, totalFare, steps, segments: [] as object[] })

function answer(journeys: object[], lrtPeakFare: number | null = null) {
  const calls: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    calls.push(url)
    return Response.json({ data: url.includes('/fares/') ? { segments: [{ fare: lrtPeakFare }] } : { journeys } })
  })
  return calls
}
const get = (search = '') => fetchSharedFare('https://api', 'KCI-BOO', 'MRTJ-BLA', new URLSearchParams(search))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-26T12:00:00+07:00') })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('fetchSharedFare', () => {
  const train = journey('train', 14000, [ride('KCI:B', 'Bogor', 'Manggarai')])
  const bus = journey('bus', 12500, [ride('TJ:9', 'Cikoko', 'Pancoran')])

  it('quotes the route the app opens on, or the one the link names', async () => {
    answer([train, bus])
    expect((await get())?.fare).toBe(14000)
    expect((await get('j=bus'))?.fare).toBe(12500)
    expect((await get('j=gone'))?.fare).toBe(14000)
  })

  it('adds what the LRT ride costs more at rush hour', async () => {
    const mixed = (lrtFare: number) => ({
      ...journey('x', 9000 + lrtFare, [ride('KCI:B', 'Bogor', 'Cawang'), ride('LRTJBDB:BK', 'Cikoko', 'Jatimulya')]),
      segments: [
        { operator: 'KCI', from: { id: 'KCI-BOO' }, to: { id: 'KCI-CW' }, fare: 9000 },
        { operator: 'LRTJBDB', from: { id: 'LRTJBDB-CKK' }, to: { id: 'LRTJBDB-JTM' }, fare: lrtFare }
      ]
    })
    const calls = answer([mixed(10000)], 18300)
    expect(await get()).toMatchObject({ fare: 19000, peakFare: 27300 })
    expect(calls[1]).toContain('/fares/LRTJBDB-CKK/LRTJBDB-JTM?at=2026-12-08T08')
    answer([mixed(5000)], 5000)
    expect(await get()).toMatchObject({ fare: 14000, peakFare: null })
  })

  it('sends the criteria on, but never the link\'s own time', async () => {
    const calls = answer([train])
    await get('from=x&paymentMethod=QRIS_TAP&modes=rail&at=2020-01-01&j=train')
    expect(calls).toHaveLength(1)
    expect(calls[0]).toContain('paymentMethod=QRIS_TAP&modes=rail&at=2026-12-08T12')
    expect(sharedFareParams(new URLSearchParams('from=x&j=train&utm=1')).toString()).toBe('j=train')
  })

  it('quotes the new tariff from 2 January 2027', async () => {
    const calls = answer([bus])
    vi.setSystemTime(new Date('2027-01-01T23:59:59+07:00'))
    await get()
    vi.setSystemTime(new Date('2027-01-02T00:00:00+07:00'))
    await get()
    expect(calls[0]).toContain('at=2026-12-08T12')
    expect(calls[1]).toContain('at=2027-01-12T12')
  })

  it('has nothing to quote for a walk or an unknown fare', async () => {
    answer([journey('walk', 0, [{ type: 'WALK' }])])
    expect(await get()).toBeNull()
    answer([journey('x', null, [ride('KCI:B', 'a', 'b')])])
    expect(await get()).toBeNull()
  })

  it('keeps one ride when the train runs on under a new number', async () => {
    answer([journey('x', 1, [ride('KCI:C', 'Angke', 'Kampung Bandan'), { type: 'STAY' }, ride('KCI:C', 'Kampung Bandan', 'Kemayoran')])])
    expect((await get())?.rides).toMatchObject([{ from: 'Angke', to: 'Kemayoran' }])
  })
})
