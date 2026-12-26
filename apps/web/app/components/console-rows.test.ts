import { describe, expect, it } from 'vitest'
import type { Searchable } from '@commute/schemas'
import { placeOf } from '~/lib/open-place'
import { consoleRows, moveActive, routeLine, type ConsoleMemory, type ConsoleRow } from './console-rows'

const station = (id: string, title: string): Searchable => ({
  type: 'STATION', title, to: `/stations/${id.replace('-', '/')}`, keywords: [title.toLowerCase()], operator: 'KCI', lines: [], data: { 'station-id': id }
})
const hub: Searchable = { type: 'HUB', title: 'Manggarai', to: '/hubs/manggarai', keywords: ['manggarai'], lines: [], data: { 'hub-id': 'manggarai' } }
const line: Searchable = {
  type: 'LINE', title: 'Lin Bogor', to: '/lines/KCI/B', keywords: ['lin bogor'], operator: 'KCI',
  line: { name: 'Lin Bogor', lineCode: 'B', colorCode: '#EE2E24', operator: 'KCI' }
}
const all = [station('KCI-MRI', 'Manggarai'), station('KCI-BOO', 'Bogor'), hub, line]
const none: ConsoleMemory = { recents: [], saved: [], routes: [] }
const links = (rows: ConsoleRow[]) => rows.map(row => row.kind === 'route' ? `${row.from.to} > ${row.to.to}` : row.place.to)

describe('consoleRows', () => {
  it('shows recent, then saved places, each once', () => {
    const recents = [{ type: 'HUB' as const, id: 'manggarai' }, { type: 'STATION' as const, id: 'KCI-BOO' }]
    expect(links(consoleRows(all, '', { ...none, recents, saved: ['KCI-BOO', 'KCI-MRI'] }))).toEqual(['/hubs/manggarai', '/stations/KCI/BOO', '/stations/KCI/MRI'])
  })

  it('skips places that no longer exist', () => {
    expect(consoleRows(all, ' b', { ...none, recents: [{ type: 'STATION', id: 'KCI-GONE' }] })).toEqual([])
  })

  it('searches stations, hubs and lines from two letters', () => {
    expect(links(consoleRows(all, ' bogor ', { ...none, saved: ['KCI-MRI'] })).sort()).toEqual(['/lines/KCI/B', '/stations/KCI/BOO'])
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
  const search = (query: string, memory = none) => links(consoleRows(network, query, memory))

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

  it('reads two codes as a route', () => {
    for (const query of ['kcisud krlmer', 'kci sud kci mer', 'sud mer', 'SUD  MER ']) expect(search(query)[0]).toBe('/stations/KCI/SUD > /stations/KCI/MER')
    expect(search('sud sud')).toEqual([])
  })

  it('offers every station a shared code names', () => {
    expect(search('sud dka').slice(0, 2)).toEqual(['/stations/KCI/SUD > /stations/MRTJ/DKA', '/stations/KCI/SUD > /stations/LRTJBDB/DKA'])
    expect(search('dka sud').slice(0, 2)).toEqual(['/stations/MRTJ/DKA > /stations/KCI/SUD', '/stations/LRTJBDB/DKA > /stations/KCI/SUD'])
  })

  it('reads "ke" as a route, by name or code, stations only', () => {
    expect(search('palmerah ke sudirman')).toEqual(['/stations/KCI/PLM > /stations/KCI/SUD'])
    expect(search('Merak KE mrtdka')).toEqual(['/stations/KCI/MER > /stations/MRTJ/DKA'])
    expect(search('sudirman > merak')).toEqual(['/stations/KCI/SUD > /stations/KCI/MER'])
    expect(search('manggarai ke sudirman')).toEqual([])
  })

  it('reads two names as a route without "ke"', () => {
    expect(search('palmerah sudirman')).toEqual(['/stations/KCI/PLM > /stations/KCI/SUD'])
    expect(search('tanjung priok mer')[0]).toBe('/stations/KCI/TPK > /stations/KCI/MER')
    expect(search('sud palmerah')).toEqual(['/stations/KCI/SUD > /stations/KCI/PLM'])
    expect(search('kcisud mrt')).toEqual(['/stations/KCI/SUD > /stations/MRTJ/DKA'])
  })

  it('never splits a real name, or a typo of one', () => {
    for (const query of ['tanjung p', 'tanjung priok', 'tanjung prio']) expect(search(query)[0]).not.toContain('>')
    expect(search('tanjung prik')[0]).not.toContain('>')
  })

  it('suggests destinations: been there, saved, recent, then popular', () => {
    const memory: ConsoleMemory = {
      routes: [{ from: 'KCI-SUD', to: 'KCI-MER' }, { from: 'KCI-PLM', to: 'KCI-TPK' }],
      saved: ['LRTJBDB-DKA'],
      recents: [{ type: 'STATION', id: 'KCI-TPK' }]
    }
    for (const query of ['sudirman ke', 'sudirman ke ']) {
      expect(search(query, memory).map(row => row.split(' > ')[1])).toEqual([
        '/stations/KCI/MER', '/stations/LRTJBDB/DKA', '/stations/KCI/TPK', '/stations/KCI/PLM', '/stations/MRTJ/DKA', '/stations/TJ/H00240P'
      ])
    }
    expect(search('sudirman ke p', memory)).toEqual(['/stations/KCI/SUD > /stations/KCI/PLM'])
    expect(search('kcisud p', memory)).toEqual(['/stations/KCI/SUD > /stations/KCI/PLM'])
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

describe('routeLine', () => {
  const on = (...codes: string[]): Searchable => ({
    ...station('KCI-X', 'X'), type: 'STATION', operator: 'KCI', lines: codes.map(lineCode => ({ name: lineCode, lineCode, colorCode: '#000000' as const, operator: 'KCI' as const }))
  })
  const code = (from: Searchable, to: Searchable) => routeLine(from, to)?.lineCode

  it('takes a shared line, the airport line last', () => {
    expect(code(on('A', 'B'), on('A', 'B', 'C'))).toBe('B')
    expect(code(on('B', 'C'), on('C'))).toBe('C')
    expect(code(on('A', 'C'), on('A'))).toBe('A')
  })

  it('falls back to the origin', () => {
    expect(code(on('A', 'B'), on('T'))).toBe('B')
    expect(code(on(), on('B'))).toBeUndefined()
  })
})

describe('placeOf', () => {
  it('names each kind for the map', () => {
    expect(all.slice(1).map(placeOf)).toEqual([{ kind: 'station', id: 'KCI-BOO' }, { kind: 'hub', slug: 'manggarai' }, { kind: 'line', key: 'KCI:B' }])
  })
})
