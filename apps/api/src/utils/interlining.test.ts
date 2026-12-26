import { describe, expect, it } from 'vitest'
import { findInterliningLineCodes, mergeInterlinedLegs } from 'utils/interlining'
import { runsOn } from 'utils/service-days'
import type { RideLeg, RouteLeg } from '@commute/tsundere'

const ride = (lineCode: string, stations: string[], distanceM: number): RideLeg => ({
  type: 'RIDE',
  lineCode,
  operator: 'LRTJBDB',
  fromStationId: `LRTJBDB-${stations[0]}`,
  toStationId: `LRTJBDB-${stations[stations.length - 1]}`,
  stationIds: stations.map(s => `LRTJBDB-${s}`),
  distanceM
})

/** The trunk both LRT Jabodebek lines run, before they fork at Cawang. */
const TRUNK = ['DKA', 'SET', 'RAS', 'KUA', 'PAN', 'CKK', 'CIL', 'CWG']

describe('findInterliningLineCodes', () => {
  it('returns both trunk lines for a leg entirely on the shared trunk', () => {
    expect(findInterliningLineCodes('LRTJBDB', TRUNK)).toEqual(['BK', 'CB'])
  })

  it('leaves out lines that are off that day', () => {
    const rasuna = ['H00114P', 'H00215P']
    expect(findInterliningLineCodes('TJ', rasuna)).toEqual(expect.arrayContaining(['13E', 'L13E']))
    const weekday = findInterliningLineCodes('TJ', rasuna, runsOn('WD'))
    expect(weekday).toContain('L13E')
    expect(weekday).not.toContain('13E')
    const saturday = findInterliningLineCodes('TJ', rasuna, runsOn('SAT'))
    expect(saturday).toContain('13E')
    expect(saturday).not.toContain('L13E')
  })

  it('detects the trunk regardless of travel direction', () => {
    expect(findInterliningLineCodes('LRTJBDB', [...TRUNK].reverse())).toEqual(['BK', 'CB'])
  })

  it('detects a mid-trunk leg that never reaches Dukuh Atas', () => {
    expect(findInterliningLineCodes('LRTJBDB', ['CKK', 'CIL', 'CWG'])).toEqual(['BK', 'CB'])
  })

  it('returns a single line for a leg that reaches the Cibubur branch', () => {
    expect(findInterliningLineCodes('LRTJBDB', [...TRUNK, 'TMI', 'KAM', 'CRC', 'HAR'])).toEqual(['CB'])
  })

  it('returns a single line for a branch-only leg (Cibubur, Harjamukti side)', () => {
    expect(findInterliningLineCodes('LRTJBDB', ['HAR', 'CRC', 'KAM', 'TMI', 'CWG'])).toEqual(['CB'])
  })

  it('returns a single line for a branch-only leg (Bekasi side)', () => {
    expect(findInterliningLineCodes('LRTJBDB', ['CWG', 'HAL', 'JBU', 'CK1', 'CK2', 'BEK', 'JTM'])).toEqual(['BK'])
  })

  it('is gated to interlining operators — KCI never reports multiple lines', () => {
    expect(findInterliningLineCodes('KCI', ['MRI', 'CKI', 'TEB'])).toEqual([])
  })

  // L13E skips stops here, so only 13E matches.
  it('finds the TJ all-stops through-line (13E) for a Puri Beta 2 → Karet run', () => {
    const run = ['H00190P', 'H00189P', 'H00001P', 'H00091P', 'H00234P', 'H00040P', 'H00214P', 'H00101P', 'H00257P', 'H00130P', 'H00041P', 'H00249P', 'H00192P']
    expect(findInterliningLineCodes('TJ', run)).toContain('13E')
  })

  // Kejagung is served towards Blok M only.
  it('matches a one-direction run (K1 via Kejagung) only in that direction', () => {
    const run = ['H00127P', 'H00266P', 'H00014P'] // Masjid Agung → Kejagung → Blok M
    expect(findInterliningLineCodes('TJ', run)).toContain('1')
    expect(findInterliningLineCodes('TJ', [...run].reverse())).not.toContain('1')
  })

  // 4D skips Setiabudi Integritas on the way back.
  it('does not claim an asymmetric line for its path read backwards', () => {
    const toIntegritas = ['H00098P', 'H00114P', 'H00215P'] // Karet Kuningan → Kuningan Madya → Setiabudi Integritas
    expect(findInterliningLineCodes('TJ', toIntegritas)).not.toContain('4D')
    expect(findInterliningLineCodes('TJ', toIntegritas)).toContain('6')
    expect(findInterliningLineCodes('TJ', [...toIntegritas].reverse())).toContain('4D')
  })
})

describe('mergeInterlinedLegs', () => {
  it('merges a trunk+branch split into one through-line leg (Dukuh Atas → Harjamukti)', () => {
    // One Cibubur train runs the whole way.
    const legs: RouteLeg[] = [
      ride('BK', ['DKA', 'SET', 'RAS', 'KUA', 'PAN', 'CKK', 'CIL', 'CWG'], 8000),
      ride('CB', ['CWG', 'TMI', 'KAM', 'CRC', 'HAR'], 5000)
    ]
    const merged = mergeInterlinedLegs(legs)
    expect(merged).toHaveLength(1)
    expect(merged[0]).toMatchObject({
      type: 'RIDE',
      lineCode: 'CB',
      fromStationId: 'LRTJBDB-DKA',
      toStationId: 'LRTJBDB-HAR',
      distanceM: 13000,
      stationIds: ['DKA', 'SET', 'RAS', 'KUA', 'PAN', 'CKK', 'CIL', 'CWG', 'TMI', 'KAM', 'CRC', 'HAR'].map(s => `LRTJBDB-${s}`)
    })
  })

  it('keeps a genuine change-of-trains split (Harjamukti → Jatimulya)', () => {
    // No line runs through, so the change is real.
    const legs: RouteLeg[] = [
      ride('CB', ['HAR', 'CRC', 'KAM', 'TMI', 'CWG'], 5000),
      ride('BK', ['CWG', 'HAL', 'JBU', 'CK1', 'CK2', 'BEK', 'JTM'], 9000)
    ]
    expect(mergeInterlinedLegs(legs).map(l => l.type)).toEqual(['RIDE', 'RIDE'])
  })

  it('leaves ordinary same-line legs untouched', () => {
    const legs: RouteLeg[] = [ride('BK', ['DKA', 'SET', 'RAS'], 2000)]
    expect(mergeInterlinedLegs(legs)).toEqual(legs)
  })
})
