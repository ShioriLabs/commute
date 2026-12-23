import { BADGES, LABEL_SIDES, type Line, type Link, type MapDoc, type MapNode, type TrackOrder } from './types'

type Raw = Record<string, unknown>

function isObject(v: unknown): v is Raw {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function fail(what: string): never {
  throw new Error(`This isn't a valid bunmo map: ${what}`)
}

function str(v: unknown, what: string): string {
  return typeof v === 'string' ? v : fail(what)
}

/** Validates an opened file. Rebuilds every object, so unknown keys don't survive. */
export function parseMap(raw: unknown): MapDoc {
  if (!isObject(raw)) fail('not a map file')
  if (raw.version !== 1) fail(`version ${String(raw.version)} isn't supported`)
  if (!isObject(raw.nodes) || !Array.isArray(raw.lines) || !Array.isArray(raw.links)) fail('missing parts')

  const nodes: Record<string, MapNode> = {}
  for (const [id, n] of Object.entries(raw.nodes)) {
    if (!/^[\w-]+$/.test(id) || !isObject(n) || !Number.isFinite(n.x) || !Number.isFinite(n.y)) fail(`node ${id}`)
    const node: MapNode = { id, x: n.x as number, y: n.y as number }
    if (isObject(n.station)) {
      node.station = {
        name: str(n.station.name, `station ${id}`),
        label: LABEL_SIDES.find(s => s === (n.station as Raw).label) ?? 'e'
      }
    }
    nodes[id] = node
  }
  const known = (id: unknown): id is string => typeof id === 'string' && Object.hasOwn(nodes, id)

  const lines = raw.lines.map((l: unknown, i): Line => {
    if (!isObject(l) || !Array.isArray(l.path) || l.path.length < 2 || !l.path.every(known)) fail(`line ${i + 1}`)
    const color = str(l.color, `line ${i + 1} colour`)
    if (!/^#[0-9a-f]{6}$/i.test(color)) fail(`line ${i + 1} colour`)
    return {
      id: str(l.id, `line ${i + 1}`),
      code: str(l.code, `line ${i + 1}`),
      name: str(l.name, `line ${i + 1}`),
      color,
      type: l.type === 'brt' ? 'brt' : 'rail',
      path: l.path as string[],
      numbers: isObject(l.numbers)
        ? Object.fromEntries(Object.entries(l.numbers).filter((e): e is [string, string] => known(e[0]) && typeof e[1] === 'string'))
        : {},
      skips: Array.isArray(l.skips) ? l.skips.filter(known) : [],
      badges: BADGES.find(b => b === l.badges) ?? 'both'
    }
  })
  if (new Set(lines.map(l => l.id)).size !== lines.length) fail('two lines share an id')

  const links = raw.links.map((l: unknown, i): Link => {
    if (!isObject(l) || !known(l.a) || !known(l.b)) fail(`link ${i + 1}`)
    return { id: str(l.id, `link ${i + 1}`), a: l.a, b: l.b }
  })

  const trackOrders: Record<string, TrackOrder> = {}
  if (isObject(raw.trackOrders)) {
    for (const [key, t] of Object.entries(raw.trackOrders)) {
      if (isObject(t) && Array.isArray(t.order) && t.order.every(o => typeof o === 'string') && typeof t.anchor === 'string') {
        trackOrders[key] = { order: t.order, anchor: t.anchor }
      }
    }
  }
  return { version: 1, name: typeof raw.name === 'string' ? raw.name : 'Untitled map', nodes, lines, links, trackOrders }
}
