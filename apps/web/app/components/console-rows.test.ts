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
