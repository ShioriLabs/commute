import { describe, expect, it } from 'vitest'
import type { OtwJourney, OtwTap } from '@commute/schemas'
import { drawnLegsOf, endsOf, feesOf, ridesOf, rowsOf } from './steps'
import { otwJourney, station } from './steps.fixture'

const tap = (direction: 'IN' | 'OUT', operator: OtwTap['operator'], extra: Partial<OtwTap> = {}): OtwTap => ({ direction, operator, ...extra })
const door = (id: string) => ({ id, ref: id.split(':')[1]!, name: null, signs: null })
const enter = (id: string, over = {}) => ({ type: 'ENTER' as const, station: station(id), tap: tap('IN', 'KCI'), ...over })
const exit = (id: string, over = {}) => ({ type: 'EXIT' as const, station: station(id), tap: tap('OUT', 'KCI'), ...over })
const walk = (from: string, to: string, over = {}) => ({ type: 'WALK' as const, from: station(from), to: station(to), distanceM: 310, durationS: 259, ...over })

/** The timeline in a few words. */
const say = (journey: OtwJourney) => rowsOf(journey).map((row) => {
  if (row.type === 'RIDE') return `RIDE ${row.ride.line}`
  const items = row.items.map((item) => {
    if (item.kind === 'GATE') return `${item.step.type}${item.step.exit ? ` ${item.step.exit.ref}` : ''}${item.step.tap ? '' : ' no tap'}`
    if (item.kind === 'WALK') return `WALK${item.step.via ? ` ${item.step.via}` : ''}`
    return item.kind
  })
  if (row.spot) return ['SPOT', ...(row.spot.walk ? ['CONCOURSE'] : []), ...items].join(', ')
  return items.join(', ')
})

const krl = { line: 'KCI:C', stops: ['KCI-CUK', 'KCI-SUD'] }
const lrt = { line: 'LRTJBDB:BK', stops: ['LRTJBDB-DKA', 'LRTJBDB-RAS'] }

describe('rowsOf', () => {
  it('hides tapping in to start and out to finish', () => {
    expect(say(otwJourney([[enter('KCI-CUK')], krl, [exit('KCI-SUD')]]))).toEqual(['RIDE KCI:C'])
  })

  it('names both doors of a change', () => {
    const journey = otwJourney([
      krl,
      [exit('KCI-SUD', { exit: door('KCI-SUD:C') }), walk('KCI-SUD', 'LRTJBDB-DKA'), enter('LRTJBDB-DKA', { exit: door('LRTJBDB-DKA:B') })],
      lrt
    ])
    expect(say(journey)).toEqual(['RIDE KCI:C', 'EXIT C, WALK, ENTER B', 'RIDE LRTJBDB:BK'])
  })

  it('keeps a tap with no door known', () => {
    const journey = otwJourney([krl, [exit('KCI-SUD'), walk('KCI-SUD', 'LRTJBDB-DKA'), enter('LRTJBDB-DKA')], lrt])
    expect(say(journey)[1]).toBe('EXIT, WALK, ENTER')
  })

  // Paid bridges (Galunggung): decided to say nothing about tapping.
  it('shows only the walk over a bridge with no taps and no doors', () => {
    const bridge = [exit('TJ-A', { tap: undefined }), walk('TJ-A', 'TJ-B'), enter('TJ-B', { tap: undefined })]
    expect(say(otwJourney([{ line: 'TJ:1', stops: ['TJ-X', 'TJ-A'] }, bridge, { line: 'TJ:6', stops: ['TJ-B', 'TJ-Y'] }]))[1]).toBe('WALK')
  })

  it('names the door a trip on foot leaves by, and not one it does not know', () => {
    const start = (over: object) => otwJourney([[exit('KCI-SUD', { tap: undefined, ...over }), walk('KCI-SUD', 'LRTJBDB-DKA'), enter('LRTJBDB-DKA')], lrt])
    expect(say(start({ exit: door('KCI-SUD:B') }))[0]).toBe('EXIT B no tap, WALK, ENTER')
    expect(say(start({}))[0]).toBe('WALK, ENTER')
  })

  it('draws a walk-only trip', () => {
    expect(say(otwJourney([[exit('KCI-SUD', { tap: undefined }), walk('KCI-SUD', 'TJ-A')]]))).toEqual(['WALK'])
  })

  it('shows the fee where the trip ends inside the corridor', () => {
    const journey = otwJourney([
      { line: 'LRTJBDB:BK', stops: ['LRTJBDB-SET', 'LRTJBDB-DKA'] },
      [exit('LRTJBDB-DKA'), walk('LRTJBDB-DKA', 'KCI-SUD'), enter('KCI-SUD'), exit('KCI-SUD', { tap: tap('OUT', 'KCI', { surcharge: { fare: 1, label: 'Koridor' } }) })]
    ])
    expect(say(journey)).toEqual(['RIDE LRTJBDB:BK', 'EXIT, WALK, ENTER, FEE'])
    expect(feesOf(journey)).toEqual([{ id: 'l1.exit2', fare: 1, label: 'Koridor', from: station('LRTJBDB-DKA'), to: station('KCI-SUD') }])
  })

  it('names the two stations a paid corridor joins, not the one in between', () => {
    const journey = otwJourney([
      { line: 'LRTJBDB:BK', stops: ['LRTJBDB-SET', 'LRTJBDB-DKA'] },
      [
        exit('LRTJBDB-DKA'), walk('LRTJBDB-DKA', 'KCI-SUD'), enter('KCI-SUD'), walk('KCI-SUD', 'KCI-SUD'),
        exit('KCI-SUD', { tap: tap('OUT', 'KCI', { surcharge: { fare: 1, label: 'Koridor' } }) }), walk('KCI-SUD', 'MRTJ-DKA'), enter('MRTJ-DKA')
      ],
      { line: 'MRTJ:M', stops: ['MRTJ-DKA', 'MRTJ-LBB'] }
    ])
    expect(say(journey)[1]).toBe('EXIT, WALK, ENTER, WALK, FEE, WALK, ENTER')
    expect(feesOf(journey)[0]).toMatchObject({ from: { id: 'LRTJBDB-DKA' }, to: { id: 'MRTJ-DKA' } })
    // The walk inside Sudirman has nothing to draw on the map.
    expect(drawnLegsOf(journey).map(leg => `${leg.from.id}>${leg.to.id}`)).toEqual(['LRTJBDB-SET>LRTJBDB-DKA', 'LRTJBDB-DKA>KCI-SUD', 'KCI-SUD>MRTJ-DKA', 'MRTJ-DKA>MRTJ-LBB'])
  })

  it('treats changing trains in one station as one spot, with its walk when known', () => {
    const toBogor = { line: 'KCI:B', stops: ['KCI-MRI', 'KCI-DP'] }
    const toManggarai = { line: 'KCI:C', stops: ['KCI-CUK', 'KCI-MRI'] }
    expect(say(otwJourney([toManggarai, toBogor]))[1]).toBe('SPOT')
    expect(say(otwJourney([toManggarai, [walk('KCI-MRI', 'KCI-MRI', { via: 'CONCOURSE', distanceM: undefined })], toBogor]))[1]).toBe('SPOT, CONCOURSE')
  })

  it('makes one line of tapping out and straight back in', () => {
    const gates = [{ type: 'TAP' as const, station: station('KCI-DU'), tap: tap('OUT', 'KCI') }, { type: 'TAP' as const, station: station('KCI-DU'), tap: tap('IN', 'KCI') }]
    expect(say(otwJourney([{ stops: ['KCI-CUK', 'KCI-DU'] }, gates, { line: 'KCI:A', stops: ['KCI-DU', 'KCI-BST'] }]))[1]).toBe('SPOT, REGATE')
  })

  it('keeps the Sudirman crossing after the gate', () => {
    const journey = otwJourney([
      { line: 'LRTJBDB:BK', stops: ['LRTJBDB-SET', 'LRTJBDB-DKA'] },
      [exit('LRTJBDB-DKA'), walk('LRTJBDB-DKA', 'KCI-SUD'), enter('KCI-SUD'), walk('KCI-SUD', 'KCI-SUD', { via: 'CROSSING', distanceM: undefined })],
      { stops: ['KCI-SUD', 'KCI-BKS'] }
    ])
    expect(say(journey)[1]).toBe('EXIT, WALK, ENTER, WALK CROSSING')
  })
})

describe('ridesOf', () => {
  it('reads a train that renumbers on the way as one ride', () => {
    const journey = otwJourney([{ stops: ['KCI-PSE', 'KCI-KPB', 'KCI-AK'], stayAt: 'KCI-KPB', run: { durationS: 300 } }])
    const [ride, ...others] = ridesOf(journey)
    expect(others).toEqual([])
    expect(ride).toMatchObject({ id: 'l0.board', distanceM: 2000, durationS: 600 })
    expect(ride!.stops.map(stop => stop.id)).toEqual(['KCI-PSE', 'KCI-KPB', 'KCI-AK'])
    expect(ride!.stays.map(stay => stay.station.id)).toEqual(['KCI-KPB'])
  })
})

describe('endsOf', () => {
  it('names where the trip really starts and ends', () => {
    expect(endsOf(otwJourney([[exit('KCI-SUD', { tap: undefined }), walk('KCI-SUD', 'TJ-A')]]))).toEqual({ from: station('KCI-SUD'), to: station('TJ-A') })
  })
})
