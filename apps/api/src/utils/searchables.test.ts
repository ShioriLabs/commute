import { describe, expect, it } from 'vitest'
import { Operator } from '@commute/constants'
import {
  buildSearchableIndex,
  directionalBaseName,
  IndexableHub,
  IndexableStation
} from 'utils/searchables'

/** `OPERATOR:code`. */
const key = (operator: Operator, lineCode: string) => `${operator}:${lineCode}`

function station(
  overrides: Partial<IndexableStation> & { id: string, name: string, code: string }
): IndexableStation {
  return {
    officialName: overrides.name,
    regionCode: 'CGK',
    searchable: true,
    score: 0,
    operator: 'TJ' as Operator,
    lines: [],
    ...overrides
  }
}

const stationItems = (index: ReturnType<typeof buildSearchableIndex>) =>
  index.items.filter(item => item.type === 'STATION')

const hubItems = (index: ReturnType<typeof buildSearchableIndex>) =>
  index.items.filter(item => item.type === 'HUB')

describe('directionalBaseName', () => {
  it('strips the "Arah …" suffix', () => {
    expect(directionalBaseName('Kali Grogol Arah Utara')).toBe('Kali Grogol')
    expect(directionalBaseName('Walikota Jakarta Barat Arah Timur')).toBe('Walikota Jakarta Barat')
  })

  it('leaves other names untouched', () => {
    expect(directionalBaseName('Ancol')).toBe('Ancol')
    // "Arah" at the start is not a direction suffix.
    expect(directionalBaseName('Arah Jaya')).toBe('Arah Jaya')
  })
})

describe('buildSearchableIndex — directional folding', () => {
  // 7R stops at Kali Grogol northbound only, so keep the union.
  const pair = [
    station({
      id: 'TJ-B01',
      name: 'Kali Grogol Arah Selatan',
      code: 'B01',
      lines: [key('TJ', '9'), key('TJ', '7T')]
    }),
    station({
      id: 'TJ-A01',
      name: 'Kali Grogol Arah Utara',
      code: 'A01',
      lines: [key('TJ', '9'), key('TJ', '7R')]
    })
  ]

  it('folds a directional pair into one item', () => {
    const items = stationItems(buildSearchableIndex(pair, []))
    expect(items).toHaveLength(1)
    expect(items[0]?.title).toBe('Kali Grogol')
  })

  it('picks the lowest code as primary, for a stable URL', () => {
    const [item] = stationItems(buildSearchableIndex(pair, []))
    expect(item?.to).toBe('/stations/TJ/A01')
    expect(item?.data?.['station-id']).toBe('TJ-A01')
  })

  it('carries the UNION of both directions\' lines, deduped', () => {
    const [item] = stationItems(buildSearchableIndex(pair, []))
    expect(item?.lineKeys?.slice().sort()).toEqual(['TJ:7R', 'TJ:7T', 'TJ:9'])
  })

  it('keeps both directions\' names and codes searchable', () => {
    const [item] = stationItems(buildSearchableIndex(pair, []))
    expect(item?.keywords).toContain('kali grogol arah utara')
    expect(item?.keywords).toContain('kali grogol arah selatan')
    expect(item?.keywords).toContain('a01')
    expect(item?.keywords).toContain('b01') // the folded code still matches
    expect(item?.keywords).toContain('kali grogol')
  })

  // A fare needs the exact boarding point.
  it('exposes the folded-away sibling ids for non-search consumers', () => {
    const [item] = stationItems(buildSearchableIndex(pair, []))
    expect(item?.data?.['station-id']).toBe('TJ-A01')
    expect(item?.data?.['station-ids']).toBe('TJ-A01,TJ-B01')
  })

  it('omits station-ids when there is nothing folded away', () => {
    const single = [station({ id: 'KCI-AC', name: 'Ancol', code: 'AC' })]
    const [item] = stationItems(buildSearchableIndex(single, []))
    expect(item?.data?.['station-id']).toBe('KCI-AC')
    // Nothing was folded.
    expect(item?.data?.['station-ids']).toBeUndefined()
  })

  it('takes the highest score across members', () => {
    const scored = [
      station({ id: 'TJ-A01', name: 'X Arah Utara', code: 'A01', score: 3 }),
      station({ id: 'TJ-B01', name: 'X Arah Selatan', code: 'B01', score: 9 })
    ]
    expect(stationItems(buildSearchableIndex(scored, []))[0]?.score).toBe(9)
  })

  it('never merges same-named stops across operators', () => {
    const crossOperator = [
      station({ id: 'TJ-A01', name: 'Dukuh Atas Arah Utara', code: 'A01' }),
      station({
        id: 'KCI-DKA',
        name: 'Dukuh Atas Arah Utara',
        code: 'DKA',
        operator: 'KCI'
      })
    ]
    expect(stationItems(buildSearchableIndex(crossOperator, []))).toHaveLength(2)
  })

  it('leaves non-directional stations untouched', () => {
    const plain = [
      station({
        id: 'KCI-AC',
        // The operator's all-caps spelling.
        name: 'Ancol',
        officialName: 'ANCOL',
        code: 'AC',
        operator: 'KCI',
        lines: [key('KCI', 'TP')]
      })
    ]
    const [item] = stationItems(buildSearchableIndex(plain, []))
    // Used as is.
    expect(item?.title).toBe('Ancol')
    expect(item?.subtitle).toBe('Commuter Line')
    expect(item?.to).toBe('/stations/KCI/AC')
    expect(item?.operator).toBe('KCI')
    expect(item?.keywords).toEqual(expect.arrayContaining(['ancol', 'ac']))
  })
})

describe('buildSearchableIndex — filtering', () => {
  it('excludes topology-only stops (searchable = false)', () => {
    const stations = [
      station({ id: 'TJ-1', name: 'Listed', code: '1' }),
      station({ id: 'TJ-2', name: 'Feeder', code: '2', searchable: false })
    ]
    const items = stationItems(buildSearchableIndex(stations, []))
    expect(items.map(item => item.title)).toEqual(['Listed'])
  })

  it('excludes stations outside Jabodetabek', () => {
    const stations = [
      station({ id: 'KCI-1', name: 'Jakarta', code: '1' }),
      station({ id: 'KCI-2', name: 'Jogja', code: '2', regionCode: 'YIA' })
    ]
    const items = stationItems(buildSearchableIndex(stations, []))
    expect(items.map(item => item.title)).toEqual(['Jakarta'])
  })

  it('omits score entirely when 0, so the field costs nothing on the wire', () => {
    const [item] = stationItems(buildSearchableIndex([station({ id: 'TJ-1', name: 'X', code: '1' })], []))
    expect(item).not.toHaveProperty('score')
  })
})

describe('buildSearchableIndex — directional hubs', () => {
  const pair = [
    station({ id: 'TJ-H00197S', name: 'Kali Grogol Arah Selatan', code: 'H00197S', lines: [key('TJ', '9')] }),
    station({ id: 'TJ-H00138S', name: 'Kali Grogol Arah Utara', code: 'H00138S', lines: [key('TJ', '9'), key('TJ', '7R')] })
  ]
  const directional: IndexableHub = {
    slug: 'kali-grogol',
    name: 'Kali Grogol',
    kind: 'directional',
    score: 0,
    members: pair.map(s => ({ name: s.name, officialName: s.officialName, code: s.code, operator: s.operator, lines: s.lines }))
  }

  it('opens the hub on the primary side, still as one STATION entry', () => {
    const index = buildSearchableIndex(pair, [directional])
    const [item] = stationItems(index)
    expect(stationItems(index)).toHaveLength(1)
    expect(item?.to).toBe('/hubs/kali-grogol?m=TJ-H00138S')
    expect(item?.data?.['hub-slug']).toBe('kali-grogol')
    // The fare picker prices either side.
    expect(item?.data?.['station-ids']).toBe('TJ-H00138S,TJ-H00197S')
  })

  it('never lists the directional hub as its own HUB entry', () => {
    expect(hubItems(buildSearchableIndex(pair, [directional]))).toHaveLength(0)
  })

  it('keeps the station link for a pair that is not a directional hub', () => {
    const [item] = stationItems(buildSearchableIndex(pair, []))
    expect(item?.to).toBe('/stations/TJ/H00138S')
    expect(item?.data?.['hub-slug']).toBeUndefined()
  })
})

describe('buildSearchableIndex — hubs', () => {
  const hub: IndexableHub = {
    slug: 'dukuh-atas',
    name: 'Dukuh Atas',
    kind: 'hub',
    score: 100,
    members: [
      {
        name: 'Sudirman',
        officialName: 'SUDIRMAN',
        code: 'SUD',
        operator: 'KCI',
        lines: [key('KCI', 'C')]
      },
      {
        name: 'Dukuh Atas BNI',
        officialName: 'DUKUH ATAS BNI',
        code: 'DKA',
        operator: 'MRTJ',
        lines: [key('MRTJ', 'M')]
      }
    ]
  }

  it('makes every member findable by name, code, and formatted name', () => {
    const [item] = buildSearchableIndex([], [hub]).items
    expect(item?.type).toBe('HUB')
    expect(item?.keywords).toEqual(expect.arrayContaining([
      'dukuh atas', 'sudirman', 'sud', 'dukuh atas bni', 'dka'
    ]))
  })

  it('labels the kind and links to the hub page', () => {
    const [item] = buildSearchableIndex([], [hub]).items
    expect(item?.subtitle).toBe('Pumpunan Moda')
    expect(item?.to).toBe('/hubs/dukuh-atas')
    expect(item?.data?.['hub-id']).toBe('dukuh-atas')
    expect(item?.score).toBe(100)
  })

  it('uses the plainer label for an integrated grouping', () => {
    const [item] = buildSearchableIndex([], [{ ...hub, kind: 'integrated' }]).items
    expect(item?.subtitle).toBe('Stasiun Terintegrasi')
  })

  // A hub spans operators, so bare codes would clash.
  it('qualifies each line by the operator of the member that serves it', () => {
    const index = buildSearchableIndex([], [hub])
    const [item] = hubItems(index)
    expect(item?.lineKeys).toEqual(['KCI:C', 'MRTJ:M'])
    for (const key of item?.lineKeys ?? []) {
      expect(index.lines[key]).toBeDefined()
    }
  })

  it('dedupes a line served by more than one member', () => {
    const shared: IndexableHub = {
      ...hub,
      members: [
        { name: 'A', code: 'A', officialName: 'A', operator: 'KCI', lines: [key('KCI', 'C')] },
        { name: 'B', code: 'B', officialName: 'A', operator: 'KCI', lines: [key('KCI', 'C')] }
      ]
    }
    expect(hubItems(buildSearchableIndex([], [shared]))[0]?.lineKeys).toEqual(['KCI:C'])
  })
})

describe('buildSearchableIndex — lines', () => {
  const index = buildSearchableIndex([], [])
  const lines = index.items.filter(item => item.type === 'LINE')

  it('excludes TJ, whose line pages need topology that does not exist yet', () => {
    expect(lines.some(item => item.operator === 'TJ')).toBe(false)
    expect(lines.some(item => item.to.startsWith('/lines/TJ/'))).toBe(false)
  })

  it('excludes the NUL placeholder operator', () => {
    expect(lines.some(item => item.operator === 'NUL')).toBe(false)
  })

  it('makes a line findable without its "Lin " prefix', () => {
    const cikarang = lines.find(item => item.title.toLowerCase().includes('cikarang'))
    expect(cikarang).toBeDefined()
    expect(cikarang?.keywords.some(keyword => !keyword.startsWith('lin '))).toBe(true)
  })

  it('carries no score, so lines rank below equally-matching stations', () => {
    for (const item of lines) expect(item).not.toHaveProperty('score')
  })
})

describe('buildSearchableIndex — line dictionary', () => {
  it('resolves every body code referenced by any item', () => {
    const stations = [
      station({
        id: 'KCI-AC',
        name: 'Ancol',
        code: 'AC',
        operator: 'KCI',
        lines: [key('KCI', 'TP')]
      })
    ]
    const index = buildSearchableIndex(stations, [])

    // A missing key shows a roundel without colour.
    expect(index.items.length).toBeGreaterThan(0)
    for (const item of index.items) {
      const keys = item.type === 'LINE' ? [item.lineKey] : item.lineKeys
      for (const key of keys) {
        expect(index.lines[key]).toBeDefined()
      }
    }
  })

  it('keys by operator, since line codes are only unique per operator', () => {
    const index = buildSearchableIndex([], [])
    for (const key of Object.keys(index.lines)) {
      expect(key).toMatch(/^[A-Z]+:/)
    }
  })

  it('carries the name and colour needed to render a roundel', () => {
    const index = buildSearchableIndex([], [])
    const entry = index.lines['KCI:C']
    expect(entry?.name).toBeTruthy()
    expect(entry?.colorCode).toMatch(/^#/)
    expect(entry?.operator).toBe('KCI')
  })
})

describe('buildSearchableIndex — nicknames', () => {
  it('adds what riders call a station', () => {
    const [item] = stationItems(buildSearchableIndex([station({ id: 'TJ-H00131P', name: 'Monumen Nasional', code: 'H00131P' })], []))
    expect(item?.keywords).toContain('monas')
  })

  it('shortens common words', () => {
    const items = stationItems(buildSearchableIndex([
      station({ id: 'KCI-PSE', name: 'Pasar Senen', code: 'PSE', operator: 'KCI' }),
      station({ id: 'KCI-TPK', name: 'Tanjung Priok', code: 'TPK', operator: 'KCI' })
    ], []))
    expect(items[0]?.keywords).toContain('ps senen')
    expect(items[1]?.keywords).toEqual(expect.arrayContaining(['tj priok', 'tg priok']))
  })
})
