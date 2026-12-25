import { describe, expect, it } from 'vitest'
import { fareEmbed, type FareEmbedInput } from './discord-embed'

const station = (name: string) => ({ id: name, name })
const ride = (line: string, from: string, to: string, headsign: string) => ({
  type: 'RIDE', line, operator: line.split(':')[0], from: station(from), to: station(to), headsign, stationCount: 2, stops: [], distanceM: 1
})
const input = (over: object) => ({
  from: { name: 'Cikini', url: 'https://x.id/stations/KCI/CKI' },
  to: { name: 'Gondangdia' },
  fareUrl: 'https://x.id/fare',
  peak: 3000,
  offPeak: 3000,
  legs: [ride('KCI:B', 'Cikini', 'Gondangdia', 'Jakarta Kota')],
  lineNames: { 'KCI:B': 'Lin Bogor', 'LRTJBDB:BK': 'Lin Bekasi', 'TJ:9': 'Blok M - Kota' },
  ...over
}) as unknown as FareEmbedInput
const texts = (over: object = {}) => JSON.parse(fareEmbed(input(over))).component.components
  .flatMap((c: { content?: string }) => c.content ?? [])

describe('fareEmbed', () => {
  it('shows the pair, the fare and the ride', () => {
    expect(texts()).toEqual(['**Cikini ➜ Gondangdia**\n# Rp3.000', 'Naik KRL Lin Bogor arah Jakarta Kota, turun di **Gondangdia**'])
  })

  it('shows both fares when rush hour costs more', () => {
    expect(texts({ peak: 20000, offPeak: 10000 })[0]).toContain('# Rp10.000\n**Rp20.000** pas jam sibuk')
  })

  it('numbers the rides, with the walk between them', () => {
    const legs = [ride('KCI:B', 'Bogor', 'Cawang', 'Jakarta Kota'), { type: 'TRANSFER', from: station('Cawang'), to: station('Cikoko') }, ride('TJ:9', 'Cikoko', 'Pancoran', 'Pluit')]
    expect(texts({ legs })[1]).toBe('1. Naik KRL Lin Bogor arah Jakarta Kota, turun di **Cawang**\n2. Jalan ke Cikoko, naik TransJakarta Koridor 9 arah Pluit, turun di **Pancoran**')
  })

  it('leaves out the direction when the ride ends there', () => {
    expect(texts({ legs: [ride('LRTJBDB:BK', 'Cikoko', 'Jatimulya', 'Jatimulya')] })[1]).toBe('Naik LRT Lin Bekasi, turun di **Jatimulya**')
  })

  // Discord rejects the whole card over any other button key.
  it('uses link buttons only', () => {
    const row = JSON.parse(fareEmbed(input({}))).component.components.at(-1)
    for (const button of row.components) expect(Object.keys(button).sort()).toEqual(['label', 'style', 'type', 'url'])
  })
})
