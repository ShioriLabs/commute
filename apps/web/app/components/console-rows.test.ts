import { describe, expect, it } from 'vitest'
import type { Searchable } from '@commute/schemas'
import { placeOf } from '~/lib/open-place'
import { consoleRows, moveActive } from './console-rows'

const station = (id: string, title: string): Searchable => ({
  type: 'STATION', title, to: `/stations/${id.replace('-', '/')}`, keywords: [title.toLowerCase()], operator: 'KCI', lines: [], data: { 'station-id': id }
})
const hub: Searchable = { type: 'HUB', title: 'Manggarai', to: '/hubs/manggarai', keywords: ['manggarai'], lines: [], data: { 'hub-id': 'manggarai' } }
const line: Searchable = {
  type: 'LINE', title: 'Lin Bogor', to: '/lines/KCI/B', keywords: ['lin bogor'], operator: 'KCI',
  line: { name: 'Lin Bogor', lineCode: 'B', colorCode: '#EE2E24', operator: 'KCI' }
}
const all = [station('KCI-MRI', 'Manggarai'), station('KCI-BOO', 'Bogor'), hub, line]
const links = (rows: Searchable[]) => rows.map(row => row.to)

describe('consoleRows', () => {
  it('shows recent, then saved places, each once', () => {
    const recents = [{ type: 'HUB' as const, id: 'manggarai' }, { type: 'STATION' as const, id: 'KCI-BOO' }]
    expect(links(consoleRows(all, '', recents, ['KCI-BOO', 'KCI-MRI']))).toEqual(['/hubs/manggarai', '/stations/KCI/BOO', '/stations/KCI/MRI'])
  })

  it('skips places that no longer exist', () => {
    expect(consoleRows(all, ' b', [{ type: 'STATION', id: 'KCI-GONE' }], [])).toEqual([])
  })

  it('searches stations, hubs and lines from two letters', () => {
    expect(links(consoleRows(all, ' bogor ', [], ['KCI-MRI'])).sort()).toEqual(['/lines/KCI/B', '/stations/KCI/BOO'])
  })
})

describe('shorthands', () => {
  const at = (operator: 'KCI' | 'MRTJ' | 'LRTJBDB' | 'TJ', code: string, title: string, score: number): Searchable => ({
    type: 'STATION', title, to: `/stations/${operator}/${code}`, keywords: [title.toLowerCase(), code.toLowerCase()], operator, score, lines: [], data: { 'station-id': `${operator}-${code}` }
  })
  const network = [
    at('KCI', 'PLM', 'Palmerah', 70), at('KCI', 'MER', 'Merak', 5), at('KCI', 'SUD', 'Sudirman', 79), at('KCI', 'TPK', 'Tanjung Priok', 20),
    at('MRTJ', 'DKA', 'Dukuh Atas BNI', 60), at('LRTJBDB', 'DKA', 'Dukuh Atas', 40), at('TJ', 'H00240P', 'Tanjung Priok', 0), hub, line
  ]
  const search = (query: string) => links(consoleRows(network, query, [], []))

  it('puts an exact code above a more popular name', () => {
    expect(search('mer')).toEqual(['/stations/KCI/MER', '/stations/KCI/PLM'])
  })

  it('reads an operator before a code, joined or not', () => {
    for (const query of ['kcisud', 'KCI SUD', 'kci-sud', 'krlsud']) expect(search(query)[0]).toBe('/stations/KCI/SUD')
    expect(search('mrtdka')[0]).toBe('/stations/MRTJ/DKA')
    expect(search('lrtjbdbdka')[0]).toBe('/stations/LRTJBDB/DKA')
    expect(search('kcib')[0]).toBe('/lines/KCI/B')
  })

  it('takes a name after the operator, and keeps other matches below', () => {
    // "tj" can also mean Tanjung.
    expect(search('tj priok')).toEqual(['/stations/TJ/H00240P', '/stations/KCI/TPK'])
  })

  it('lists an operator on its own', () => {
    expect(search('lrt')).toEqual(['/stations/LRTJBDB/DKA'])
  })
})

describe('moveActive', () => {
  it('goes up to the next best, and stops at both ends', () => {
    expect(moveActive('ArrowUp', 0, 3)).toBe(1)
    expect(moveActive('ArrowUp', 2, 3)).toBe(2)
    expect(moveActive('ArrowDown', 1, 3)).toBe(0)
    expect(moveActive('ArrowDown', 0, 3)).toBe(0)
  })

  it('ignores other keys and an empty list', () => {
    expect(moveActive('a', 0, 3)).toBeNull()
    expect(moveActive('ArrowUp', 0, 0)).toBeNull()
  })
})

describe('placeOf', () => {
  it('names each kind for the map', () => {
    expect(all.slice(1).map(placeOf)).toEqual([{ kind: 'station', id: 'KCI-BOO' }, { kind: 'hub', slug: 'manggarai' }, { kind: 'line', key: 'KCI:B' }])
  })
})
