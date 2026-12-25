import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchSharedFare, sharedFareParams } from './shared-fare'

const ride = (line: string, from: string, to: string) => ({ type: 'RIDE', line, operator: line.split(':')[0], headsign: null, stops: [{ name: from }, { name: to }] })
const journey = (key: string, totalFare: number | null, steps: object[]) => ({ key, totalFare, steps })

function answer(byHour: Record<string, object[]>) {
  const calls: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    calls.push(url)
    const hour = new URL(url).searchParams.get('at')!.slice(11, 13)
    return Response.json({ data: { journeys: byHour[hour] ?? [] } })
  })
  return calls
}
const get = (search = '') => fetchSharedFare('https://api', 'KCI-BOO', 'MRTJ-BLA', new URLSearchParams(search))

afterEach(() => vi.unstubAllGlobals())

describe('fetchSharedFare', () => {
  const train = journey('train', 14000, [ride('KCI:B', 'Bogor', 'Manggarai')])
  const bus = journey('bus', 12500, [ride('TJ:9', 'Cikoko', 'Pancoran')])

  it('quotes the route the app opens on, or the one the link names', async () => {
    answer({ 12: [train, bus] })
    expect((await get())?.fare).toBe(14000)
    expect((await get('j=bus'))?.fare).toBe(12500)
    expect((await get('j=gone'))?.fare).toBe(14000)
  })

  it('compares rush hour on the same route', async () => {
    const lrt = (fare: number) => journey('lrt', fare, [ride('LRTJBDB:BK', 'Dukuh Atas', 'Jatimulya')])
    answer({ '12': [lrt(10000)], '08': [train, lrt(20000)] })
    expect(await get()).toMatchObject({ fare: 10000, peakFare: 20000 })
    answer({ '12': [lrt(5000)], '08': [lrt(5000)] })
    expect(await get()).toMatchObject({ fare: 5000, peakFare: null })
  })

  it('sends the criteria on, but never the link\'s own time', async () => {
    const calls = answer({ 12: [train] })
    await get('from=x&paymentMethod=QRIS_TAP&modes=rail&at=2020-01-01&j=train')
    expect(calls).toHaveLength(1)
    expect(calls[0]).toContain('paymentMethod=QRIS_TAP&modes=rail&at=2026-12-08T12')
    expect(sharedFareParams(new URLSearchParams('from=x&j=train&utm=1')).toString()).toBe('j=train')
  })

  it('has nothing to quote for a walk or an unknown fare', async () => {
    answer({ 12: [journey('walk', 0, [{ type: 'WALK' }])] })
    expect(await get()).toBeNull()
    answer({ 12: [journey('x', null, [ride('KCI:B', 'a', 'b')])] })
    expect(await get()).toBeNull()
  })

  it('keeps one ride when the train runs on under a new number', async () => {
    answer({ 12: [journey('x', 1, [ride('KCI:C', 'Angke', 'Kampung Bandan'), { type: 'STAY' }, ride('KCI:C', 'Kampung Bandan', 'Kemayoran')])] })
    expect((await get())?.rides).toMatchObject([{ from: 'Angke', to: 'Kemayoran' }])
  })
})
