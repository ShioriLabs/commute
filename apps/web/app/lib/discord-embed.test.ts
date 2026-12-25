import { describe, expect, it } from 'vitest'
import { fareEmbed, type FareEmbedInput } from './discord-embed'

const ride = (line: string, from: string, to: string, headsign: string) => ({ line, lines: [line], operator: line.split(':')[0]!, from, to, headsign })
const input = (price: Partial<FareEmbedInput['price']>): FareEmbedInput => ({
  from: { name: 'Cikini', url: 'https://x.id/stations/KCI/CKI' },
  to: { name: 'Gondangdia' },
  fareUrl: 'https://x.id/fare',
  price: { fare: 3000, peakFare: null, rides: [ride('KCI:B', 'Cikini', 'Gondangdia', 'Jakarta Kota')], ...price },
  lineNames: { 'KCI:B': 'Lin Bogor', 'LRTJBDB:BK': 'Lin Bekasi', 'TJ:9': 'Blok M - Kota' }
})
const texts = (over: Partial<FareEmbedInput['price']> = {}) => JSON.parse(fareEmbed(input(over))).component.components
  .flatMap((c: { content?: string }) => c.content ?? [])

describe('fareEmbed', () => {
  it('shows the pair, the fare and the ride', () => {
    expect(texts()).toEqual(['**Cikini ➜ Gondangdia**\n# Rp3.000', 'Naik KRL Lin Bogor arah Jakarta Kota, turun di **Gondangdia**'])
  })

  it('says a free ride is free', () => {
    const rides = [ride('APCGK:KLB', 'Terminal 1', 'Terminal 3', 'Terminal 3')]
    expect(texts({ fare: 0, rides })).toEqual(['**Cikini ➜ Gondangdia**\n# Gratis', 'Naik Kalayang, turun di **Terminal 3**'])
  })

  it('shows both fares when rush hour costs more', () => {
    expect(texts({ peakFare: 20000, fare: 10000 })[0]).toContain('# Rp10.000\n**Rp20.000** pas jam sibuk')
  })

  it('numbers the rides, with the walk between them', () => {
    const rides = [ride('KCI:B', 'Bogor', 'Cawang', 'Jakarta Kota'), ride('TJ:9', 'Cikoko', 'Pancoran', 'Pluit')]
    expect(texts({ rides })[1]).toBe('1. Naik KRL Lin Bogor arah Jakarta Kota, turun di **Cawang**\n2. Jalan ke Cikoko, naik TransJakarta Koridor 9 arah Pluit, turun di **Pancoran**')
  })

  it('leaves out the direction when the ride ends there', () => {
    expect(texts({ rides: [ride('LRTJBDB:BK', 'Cikoko', 'Jatimulya', 'Jatimulya')] })[1]).toBe('Naik LRT Lin Bekasi, turun di **Jatimulya**')
  })

  // Discord rejects the whole card over any other button key.
  it('uses link buttons only', () => {
    const row = JSON.parse(fareEmbed(input({}))).component.components.at(-1)
    for (const button of row.components) expect(Object.keys(button).sort()).toEqual(['label', 'style', 'type', 'url'])
  })
})
