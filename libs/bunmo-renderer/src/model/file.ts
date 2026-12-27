import { normalized } from './edit'
import { AREA_KINDS, BADGES, ICON_NAMES, isStrip, LABEL_ALIGNS, LABEL_SIDES, LINE_TYPES, SECTION_STYLES, TEXT_FONTS, TEXT_STYLES, type Area, type LabelAlign, type Line, type LineCode, type Link, type MapDoc, type MapIcon, type MapNode, type MapText, type Point, type TextFont, type TrackOrder } from './types'

type Raw = Record<string, unknown>

function isObject(v: unknown): v is Raw {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function fail(what: string): never {
  throw new Error(`This isn't a valid bunmo! map: ${what}`)
}

function str(v: unknown, what: string): string {
  return typeof v === 'string' ? v : fail(what)
}

/** Far past any real map. The layout can't cope with much more. */
const FURTHEST = 1_000_000
const inReach = (v: unknown) => typeof v === 'number' && Math.abs(v) <= FURTHEST

function point(v: unknown, what: string): Point {
  if (!isObject(v) || !inReach(v.x) || !inReach(v.y)) fail(what)
  return { x: v.x as number, y: v.y as number }
}

/** A list older files may lack. */
function list<T>(raw: unknown, what: string, parse: (item: Raw, name: string) => T): T[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) fail(what)
  return raw.map((v: unknown, i) => isObject(v) ? parse(v, `${what} ${i + 1}`) : fail(`${what} ${i + 1}`))
}

/** Reads a map file, as FORMAT.md describes it. Unknown keys don't survive, and hand-written track is tidied like an edit would. */
export function parseMap(raw: unknown): MapDoc {
  if (!isObject(raw)) fail('not a map file')
  // Maps saved before the format was written down say 1 or 2. Drop those before a real version 1.
  if (typeof raw.version === 'number' && raw.version > 2) throw new Error('This map was made with a newer version of bunmo!')
  if (![0, 1, 2].includes(raw.version as number)) fail(`version ${String(raw.version)} isn't supported`)
  if (!isObject(raw.nodes) || !Array.isArray(raw.lines) || !Array.isArray(raw.links)) fail('missing parts')

  const nodes: Record<string, MapNode> = {}
  for (const [id, n] of Object.entries(raw.nodes)) {
    if (!/^[\w-]+$/.test(id) || id === '__proto__' || !isObject(n)) fail(`node ${id}`)
    const node: MapNode = { id, ...point(n, `node ${id}`), ...inReach(n.curve) && (n.curve as number) > 0 && { curve: n.curve as number } }
    if (isObject(n.station)) {
      node.station = {
        name: str(n.station.name, `station ${id}`),
        label: LABEL_SIDES.find(s => s === (n.station as Raw).label) ?? 'e',
        // Older files didn't say. Leave their labels where they were.
        pinned: n.station.pinned !== false,
        ...typeof n.station.ref === 'string' && n.station.ref && { ref: n.station.ref },
        ...LABEL_ALIGNS.some(a => a === (n.station as Raw).align) && { align: n.station.align as LabelAlign },
        ...typeof n.station.numberAbove === 'boolean' && { numberAbove: n.station.numberAbove },
        ...n.station.nudge !== undefined && { nudge: point(n.station.nudge, `station ${id}`) },
        ...n.station.closed === true && { closed: true },
        ...n.station.planned === true && { planned: true }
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
      type: LINE_TYPES.find(t => t === l.type) ?? 'rail',
      path: l.path as string[],
      numbers: isObject(l.numbers)
        ? Object.fromEntries(Object.entries(l.numbers).filter((e): e is [string, string] => known(e[0]) && typeof e[1] === 'string'))
        : {},
      skips: Array.isArray(l.skips) ? l.skips.filter(known) : [],
      badges: BADGES.find(b => b === l.badges) ?? 'both',
      badgesAt: isObject(l.badgesAt)
        ? Object.fromEntries(Object.entries(l.badgesAt).filter((e): e is [string, string] => known(e[0]) && typeof e[1] === 'string'))
        : {},
      sections: isObject(l.sections)
        ? Object.fromEntries(Object.entries(l.sections).flatMap(([key, v]) => {
            const style = SECTION_STYLES.find(s => s === v)
            return style ? [[key, style]] : []
          }))
        : {},
      oneWay: isObject(l.oneWay)
        ? Object.fromEntries(Object.entries(l.oneWay).filter((e): e is [string, 'forward' | 'back'] => known(e[0]) && (e[1] === 'forward' || e[1] === 'back')))
        : {},
      beside: l.beside === true,
      besideText: typeof l.besideText === 'string' ? l.besideText : '',
      besideAt: isObject(l.besideAt)
        ? Object.fromEntries(Object.entries(l.besideAt).filter((e): e is [string, string] => known(e[0]) && typeof e[1] === 'string'))
        : {},
      ...isObject(l.badgeSpots) && { badgeSpots: Object.fromEntries(Object.entries(l.badgeSpots).flatMap(([node, at]) => known(node) && Array.isArray(at) && at.length ? [[node, at.map(p => point(p, `line ${i + 1} badge`))]] : [])) },
      ...Array.isArray(l.codes) && { codes: list(l.codes, 'code', (c, name): LineCode => ({ ...point(c, name), text: str(c.text, name), turn: Number.isFinite(c.turn) ? c.turn as number : 0 })) },
      ...typeof l.branchOf === 'string' && { branchOf: l.branchOf }
    }
  })
  if (new Set(lines.map(l => l.id)).size !== lines.length) fail('two lines share an id')
  for (const line of lines) {
    const main = line.branchOf !== undefined && lines.find(l => l.id === line.branchOf)
    if (main !== false && (!main || main === line || main.branchOf)) delete line.branchOf
  }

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
  const areas = list(raw.areas, 'area', (a, name): Area => {
    const kind = AREA_KINDS.find(k => k === a.kind) ?? fail(name)
    if (!Array.isArray(a.points) || a.points.length < (isStrip(kind) ? 2 : 3)) fail(name)
    return {
      id: str(a.id, name),
      kind,
      points: a.points.map(p => point(p, name)),
      width: Number.isFinite(a.width) ? Math.max(1, a.width as number) : 40,
      ...inReach(a.radius) && (a.radius as number) >= 0 && { radius: a.radius as number }
    }
  })
  const texts = list(raw.texts, 'text', (t, name): MapText => ({
    id: str(t.id, name),
    ...point(t, name),
    text: str(t.text, name),
    style: TEXT_STYLES.find(s => s === t.style) ?? 'place',
    turn: t.turn === 45 || t.turn === 90 ? t.turn : 0,
    ...inReach(t.size) && (t.size as number) > 0 && { size: t.size as number },
    ...typeof t.color === 'string' && /^#[0-9a-f]{6}$/i.test(t.color) && { color: t.color },
    ...TEXT_FONTS.some(f => f === t.font) && { font: t.font as TextFont }
  }))
  const icons = list(raw.icons, 'icon', (c, name): MapIcon => ({
    id: str(c.id, name),
    ...point(c, name),
    icon: ICON_NAMES.find(n => n === c.icon) ?? fail(name)
  }))
  const s = isObject(raw.sheet) ? raw.sheet : {}
  const sheet = {
    shown: s.shown === true,
    title: typeof s.title === 'string' ? s.title : '',
    subtitle: typeof s.subtitle === 'string' ? s.subtitle : ''
  }
  return normalized({ version: 0, name: typeof raw.name === 'string' ? raw.name : 'Untitled map', nodes, lines, links, trackOrders, areas, texts, icons, sheet })
}
