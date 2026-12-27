import { readFileSync } from 'node:fs'
import { Ajv } from 'ajv'
import { describe, expect, it } from 'vitest'
import schema from '../bunmofile.schema.json' with { type: 'json' }
import { dukuhAtas } from './examples/dukuh-atas'
import { normalized } from './model/edit'
import { parseMap } from './model/file'
import { AREA_KINDS, BADGES, ICON_NAMES, LABEL_ALIGNS, LABEL_SIDES, LINE_TYPES, SECTION_STYLES, TEXT_FONTS, TEXT_STYLES } from './model/types'
import { buildScene } from './scene/build-scene'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const json = (path: string): unknown => JSON.parse(read(path))
const FORMAT = read('FORMAT.md')
const example = JSON.parse(/```json\n([\s\S]*?)```/.exec(FORMAT)![1]) as { nodes: Record<string, object>, lines: object[] }

const valid = new Ajv().compile(schema)

/** The schema, but refusing any field it doesn't list. */
function closed(part: unknown): unknown {
  if (Array.isArray(part)) return part.map(closed)
  if (typeof part !== 'object' || part === null) return part
  const next = Object.fromEntries(Object.entries(part).map(([k, v]) => [k, closed(v)]))
  return part && 'type' in part && part.type === 'object' && 'properties' in part ? { ...next, additionalProperties: false } : next
}
const complete = new Ajv().compile(closed(schema) as object)

const files: [string, unknown][] = [
  ...['taichung', 'taichung-raya', 'taichung-300', 'transjakarta-6', 'kaohsiung', 'taoyuan', 'taipei', 'new-york-ace', 'bart-locked-in', 'pyongyang', 'glasgow', 'peachfield', 'redwood', 'galactic-railroad'].map((f): [string, unknown] => [f, json(`fixtures/${f}.json`)]),
  ['dukuh-atas', JSON.parse(JSON.stringify(dukuhAtas()))]
]

describe.each(files)('%s', (_, file) => {
  it('fits the schema, which knows every field in it', () => {
    complete(file)
    expect(complete.errors).toBeNull()
  })

  it('is tidy', () => {
    const doc = parseMap(file)
    expect(normalized(doc)).toEqual(doc)
    expect(doc).toEqual(file)
  })
})

it('has an example that works', () => {
  valid(example)
  expect(valid.errors).toBeNull()
  const doc = parseMap(example)
  expect(Object.keys(doc.nodes)).toEqual(Object.keys(example.nodes))
  expect(buildScene(doc).spots.size).toBe(4)
})

it('allows the same values in the code, the schema and the document', () => {
  const { definitions: d } = schema
  const lists: [readonly string[], string[]][] = [
    [LABEL_SIDES, d.station.properties.label.enum],
    [LABEL_ALIGNS, d.station.properties.align.enum],
    [LINE_TYPES, d.line.properties.type.enum],
    [BADGES, d.line.properties.badges.enum],
    [SECTION_STYLES, d.line.properties.sections.additionalProperties.enum],
    [AREA_KINDS, d.area.properties.kind.enum],
    [TEXT_STYLES, d.text.properties.style.enum],
    [TEXT_FONTS, d.text.properties.font.enum],
    [ICON_NAMES, d.icon.properties.icon.enum]
  ]
  for (const [code, listed] of lists) {
    expect(listed).toEqual([...code])
    for (const value of code) expect(FORMAT).toContain(`\`${value}\``)
  }
})

it('reads left out fields as the defaults the schema gives', () => {
  const bare = {
    ...example,
    areas: [{ id: 'a', kind: 'river', points: [{ x: 0, y: 0 }, { x: 50, y: 0 }] }],
    texts: [{ id: 't', x: 0, y: 0, text: 'T' }],
    sheet: {}
  }
  const filled = structuredClone(bare)
  new Ajv({ useDefaults: true }).compile(schema)(filled)
  const { nodes, ...rest } = filled
  const withIds = Object.fromEntries(Object.entries(nodes).map(([id, n]) => [id, { id, ...n }]))
  expect(parseMap(bare)).toEqual({ trackOrders: {}, icons: [], ...rest, nodes: withIds })
})

describe('files from other programs', () => {
  const station = (x: number, y: number) => ({ x, y, station: { name: 'S' } })
  const map = (nodes: object, ...paths: string[][]) => ({
    version: 0, nodes, links: [], lines: paths.map((path, i) => ({ id: `l${i}`, code: '', name: '', color: '#000000', path }))
  })

  it('bends track that is off angle', () => {
    const { nodes, lines } = parseMap(map({ a: station(0, 0), b: station(300, 100) }, ['a', 'b']))
    expect(lines[0].path).toHaveLength(3)
    expect(nodes[lines[0].path[1]]).toMatchObject({ x: 200, y: 0 })
  })

  it('adds the nodes a path passes over, and joins nodes in one place', () => {
    const { nodes, lines } = parseMap(map({ a: station(0, 0), b: station(100, 0), c: station(200, 0), d: station(100, 0) }, ['a', 'c'], ['d', 'c']))
    expect(Object.keys(nodes)).toHaveLength(3)
    expect(lines.map(l => l.path)).toEqual([['a', 'b', 'c'], ['b', 'c']])
  })

  it('puts the first line of a track order on the left, facing along the key', () => {
    const nodes = { a: station(0, 0), b: station(300, 0) }
    const at = (order: string[], anchor: string) => {
      const doc = parseMap({ ...map(nodes, ['a', 'b'], ['b', 'a']), trackOrders: { 'a|b': { order, anchor } } })
      return buildScene(doc).lines.map(l => Math.round(l.points[0].y))
    }
    expect(at(['l0', 'l1'], 'l0')).toEqual([0, 40])
    expect(at(['l0', 'l1'], 'l1')).toEqual([-40, 0])
    expect(at(['l1', 'l0'], 'l0')).toEqual([0, -40])
    expect(at(['l1', 'gone'], 'gone')).toEqual([40, 0])
  })

  it('refuses what it cannot draw', () => {
    expect(() => parseMap(map({ a: station(-1e308, 0), b: station(1e308, 0) }, ['a', 'b']))).toThrow('node a')
    expect(() => parseMap(JSON.parse('{"version":0,"nodes":{"__proto__":{"x":0,"y":0}},"lines":[],"links":[]}'))).toThrow('node __proto__')
    expect(() => parseMap({ ...map({}), version: 3 })).toThrow('newer version')
    expect(() => parseMap({ ...map({}), icons: [{ id: 'i', x: 0, y: 0, icon: 'cat' }] })).toThrow('icon 1')
  })

  it('draws a branch that comes back to where it left', () => {
    const file = map({ a: station(0, 0), b: station(300, 0), c: { x: 300, y: 300 }, d: { x: 0, y: 300 } }, ['a', 'b'], ['b', 'c', 'd', 'b'])
    Object.assign(file.lines[1], { branchOf: 'l0', sections: { 'c|d': 'planned' } })
    const doc = parseMap(file)
    expect(doc.lines[1].branchOf).toBe('l0')
    const [main, loop] = buildScene(doc).lines
    expect(loop.points[0]).toEqual(main.points[main.points.length - 1])
    expect(loop.points[loop.points.length - 1]).toEqual(loop.points[0])
  })

  it('frees a branch whose line comes to nothing', () => {
    const file = map({ a: station(0, 0), b: station(300, 0) }, ['a', 'a'], ['a', 'b'])
    Object.assign(file.lines[1], { branchOf: 'l0' })
    const { lines } = parseMap(file)
    expect(lines.map(l => [l.id, l.branchOf])).toEqual([['l1', undefined]])
  })

  it('stays quick at the furthest coordinates', () => {
    const doc = parseMap(map({ a: station(-1e6, -1e6), b: station(1e6, 1e6) }, ['a', 'b']))
    const start = performance.now()
    buildScene(doc)
    expect(performance.now() - start).toBeLessThan(2000)
  })
})
