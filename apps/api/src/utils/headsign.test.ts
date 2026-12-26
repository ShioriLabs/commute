import { describe, expect, it } from 'vitest'
import { TOPOLOGY } from 'db/data/topology'
import { computeHeadsignCode } from 'utils/headsign'

// Use the real TOPOLOGY.
describe('computeHeadsignCode', () => {
  it('resolves both directions on a linear line (MRT)', () => {
    expect(computeHeadsignCode('MRTJ', 'M', ['BLA', 'BLM', 'SSM'])).toEqual({ code: 'BHI', viaCode: null })
    expect(computeHeadsignCode('MRTJ', 'M', ['SSM', 'BLM', 'BLA'])).toEqual({ code: 'LBB', viaCode: null })
  })

  it('returns the alight station when the leg ends at the terminus', () => {
    expect(computeHeadsignCode('MRTJ', 'M', ['DKA', 'BHI'])).toEqual({ code: 'BHI', viaCode: null })
  })

  it('follows the mainline continuation through the Citayam junction', () => {
    expect(computeHeadsignCode('KCI', 'B', ['UI', 'POC', 'DPB', 'DP'])).toEqual({ code: 'BOO', viaCode: null })
  })

  it('walks onto the Nambo ramp when the leg already rides it', () => {
    expect(computeHeadsignCode('KCI', 'B', ['DP', 'CTA', 'PDRG'])).toEqual({ code: 'NMO', viaCode: null })
  })

  it('resolves northbound Bogor-line legs to Jakarta Kota', () => {
    expect(computeHeadsignCode('KCI', 'B', ['DP', 'DPB', 'POC'])).toEqual({ code: 'JAKK', viaCode: null })
  })

  it('resolves the Cikarang loop stick eastbound to Cikarang', () => {
    expect(computeHeadsignCode('KCI', 'C', ['KLD', 'BUA'])).toEqual({ code: 'CKR', viaCode: null })
  })

  it('returns null at the loop mouth (Jatinegara, both sides ahead)', () => {
    expect(computeHeadsignCode('KCI', 'C', ['CUK', 'KLDB', 'BUA', 'KLD', 'JNG'])).toBe(null)
  })

  it('stops loop walks at the mid-loop service termini (Angke/Kampung Bandan)', () => {
    // Must not circle the loop and say "Cikarang".
    expect(computeHeadsignCode('KCI', 'C', ['MRI', 'SUD'])).toEqual({ code: 'AK', viaCode: null })
    // The Pasar Senen side ends at Kampung Bandan.
    expect(computeHeadsignCode('KCI', 'C', ['GST', 'PSE'])).toEqual({ code: 'KPB', viaCode: null })
  })

  it('resolves a leg that runs through a one-way stop without calling', () => {
    // PSE is passed southbound, so it must not look like a fork at GST.
    expect(computeHeadsignCode('KCI', 'C', ['KMO', 'GST'])).toEqual({ code: 'CKR', viaCode: null })
    expect(computeHeadsignCode('KCI', 'C', ['KPB', 'RJW', 'KMO', 'GST'])).toEqual({ code: 'CKR', viaCode: null })
  })

  it('resolves loop legs heading toward the mouth out to the stick', () => {
    expect(computeHeadsignCode('KCI', 'C', ['SUD', 'MRI'])).toEqual({ code: 'CKR', viaCode: null })
  })

  it('adds the loop side as via when boarding outside the loop', () => {
    // Both sides leave Jatinegara the same way.
    expect(computeHeadsignCode('KCI', 'C', ['CUK', 'KLDB', 'BUA', 'KLD', 'JNG', 'POK', 'KMT', 'GST', 'PSE']))
      .toEqual({ code: 'KPB', viaCode: 'PSE' })
    expect(computeHeadsignCode('KCI', 'C', ['CUK', 'KLDB', 'BUA', 'KLD', 'JNG', 'MTR', 'MRI', 'SUD']))
      .toEqual({ code: 'AK', viaCode: 'MRI' })
  })

  // These lines call at different stops each way, which the graph sees as a fork.
  it('reads the terminus of a corridor from the stop list for that direction', () => {
    const terminus = (line: string, codes: string[]) => computeHeadsignCode('TJ', line, codes)
    // Kuningan Madya to Karet Kuningan.
    expect(terminus('L13E', ['H00114P', 'H00098P'])).toEqual({ code: 'H00190P', viaCode: null })
    expect(terminus('L13E', ['H00098P', 'H00114P'])).toEqual({ code: 'H00118P', viaCode: null })
  })

  it('signs 13 for CBD Ciledug, not the turnaround past it', () => {
    // Tegal Mampang to Rawa Barat.
    expect(computeHeadsignCode('TJ', '13', ['H00246P', 'H00192P'])?.code).toBe('H00031P')
  })

  it('gives every ride on a corridor with two stop lists a direction', () => {
    const missing = TOPOLOGY.filter(line => line.pathReverse).flatMap(line => [line.path, line.pathReverse!].flatMap((list) => {
      const codes = list.map(stop => stop.station)
      return codes.flatMap((from, i) => codes.slice(i + 1)
        .filter((_, k) => computeHeadsignCode(line.operator, line.lineCode, codes.slice(i, i + k + 2)) === null)
        .map(to => `${line.lineCode} ${from}>${to}`))
    }))
    expect(missing).toEqual([])
  })

  it('returns null for lines without topology', () => {
    expect(computeHeadsignCode('KCI', 'ZZ', ['DP', 'DPB'])).toBe(null)
  })

  it('returns null for single-station input', () => {
    expect(computeHeadsignCode('MRTJ', 'M', ['BLA'])).toBe(null)
  })
})
