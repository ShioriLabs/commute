/*
 * Flattens the map's Phosphor icons (MIT) into polygons, so every output draws
 * the same shapes. Writes src/assets/icons.json. Run: pnpm build:icons
 */
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import {
  AirplaneTiltIcon, BankIcon, BoatIcon, BusIcon, CastleTurretIcon, GraduationCapIcon, HospitalIcon,
  PawPrintIcon, ShoppingBagIcon, SoccerBallIcon, TrainIcon, TramIcon, TreeIcon
} from '@phosphor-icons/react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { IconName } from '../src/model/types'

const ICONS: Record<IconName, typeof BusIcon> = {
  bus: BusIcon,
  airport: AirplaneTiltIcon,
  train: TrainIcon,
  lrt: TramIcon,
  ferry: BoatIcon,
  stadium: SoccerBallIcon,
  park: TreeIcon,
  museum: BankIcon,
  hospital: HospitalIcon,
  shopping: ShoppingBagIcon,
  university: GraduationCapIcon,
  monument: CastleTurretIcon,
  zoo: PawPrintIcon
}
type P = [number, number]

/** Closed contours of an SVG path, curves cut into short straight pieces. */
function flatten(d: string): P[][] {
  const tokens = [...d.matchAll(/([a-z])([^a-z]*)/gi)]
  const contours: P[][] = []
  let [x, y] = [0, 0]
  let start: P = [0, 0]
  let control: P | null = null
  const line = (nx: number, ny: number) => {
    contours.at(-1)!.push([nx, ny]);
    [x, y] = [nx, ny]
  }
  const cubic = (a: P, b: P, c: P) => {
    const from: P = [x, y]
    const steps = Math.max(2, Math.ceil(Math.sqrt(Math.hypot(a[0] - x, a[1] - y) + Math.hypot(b[0] - a[0], b[1] - a[1]) + Math.hypot(c[0] - b[0], c[1] - b[1]))))
    for (let i = 1; i <= steps; i++) {
      const t = i / steps
      const u = 1 - t
      const at = (k: 0 | 1) => u ** 3 * from[k] + 3 * u * u * t * a[k] + 3 * u * t * t * b[k] + t ** 3 * c[k]
      line(at(0), at(1))
    }
    control = b
  }
  for (const [, command, rest] of tokens) {
    const upper = command.toUpperCase()
    const relative = command !== upper
    const args = numbers(rest, upper === 'A')
    const size = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, A: 7, Z: 0 }[upper]
    if (size === undefined) throw new Error(`Path command ${command} isn't supported`)
    if (upper === 'Z') {
      [x, y] = start
      continue
    }
    for (let i = 0; i < args.length; i += size) {
      const a = args.slice(i, i + size)
      const before: P | null = control
      control = null
      const [ox, oy] = relative ? [x, y] : [0, 0]
      if (upper === 'M' && i === 0) {
        [x, y] = [a[0] + ox, a[1] + oy]
        start = [x, y]
        contours.push([start])
      } else if (upper === 'M' || upper === 'L') line(a[0] + ox, a[1] + oy)
      else if (upper === 'H') line(a[0] + ox, y)
      else if (upper === 'V') line(x, a[0] + oy)
      else if (upper === 'C') cubic([a[0] + ox, a[1] + oy], [a[2] + ox, a[3] + oy], [a[4] + ox, a[5] + oy])
      else if (upper === 'S') cubic(before ? [2 * x - before[0], 2 * y - before[1]] : [x, y], [a[0] + ox, a[1] + oy], [a[2] + ox, a[3] + oy])
      else for (const p of arc([x, y], a, [a[5] + ox, a[6] + oy])) line(...p)
    }
  }
  return contours
}

/** Arc flags may run into the next number, as in "a8,8,0,00-8,8". */
function numbers(s: string, arcs: boolean): number[] {
  const out: number[] = []
  let rest = s.replace(/^[\s,]+/, '')
  while (rest) {
    const flag = arcs && (out.length % 7 === 3 || out.length % 7 === 4)
    const found = rest.match(flag ? /^[01]/ : /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?/i)
    if (!found) throw new Error(`Can't read "${rest}"`)
    out.push(Number(found[0]))
    rest = rest.slice(found[0].length).replace(/^[\s,]+/, '')
  }
  return out
}

/** SVG 1.1 appendix F.6.5: endpoints to centre. */
function arc([x1, y1]: P, [rx0, ry0, turn, large, sweep]: number[], [x2, y2]: P): P[] {
  const phi = turn * Math.PI / 180
  const [cos, sin] = [Math.cos(phi), Math.sin(phi)]
  const [dx, dy] = [(x1 - x2) / 2, (y1 - y2) / 2]
  const [px, py] = [cos * dx + sin * dy, -sin * dx + cos * dy]
  const grow = Math.max(1, Math.sqrt((px / rx0) ** 2 + (py / ry0) ** 2))
  const [rx, ry] = [rx0 * grow, ry0 * grow]
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * ry) ** 2 / ((rx * py) ** 2 + (ry * px) ** 2) - 1))
  const [cx1, cy1] = [k * rx * py / ry, -k * ry * px / rx]
  const [cx, cy] = [cos * cx1 - sin * cy1 + (x1 + x2) / 2, sin * cx1 + cos * cy1 + (y1 + y2) / 2]
  const from = Math.atan2((py - cy1) / ry, (px - cx1) / rx)
  let sweepBy = Math.atan2((-py - cy1) / ry, (-px - cx1) / rx) - from
  if (sweep && sweepBy < 0) sweepBy += 2 * Math.PI
  if (!sweep && sweepBy > 0) sweepBy -= 2 * Math.PI
  const steps = Math.max(2, Math.ceil(Math.abs(sweepBy) * Math.sqrt(Math.max(rx, ry)) / 1.2))
  return Array.from({ length: steps }, (_, i): P => {
    const a = from + sweepBy * (i + 1) / steps
    return [cx + rx * Math.cos(a) * cos - ry * Math.sin(a) * sin, cy + rx * Math.cos(a) * sin + ry * Math.sin(a) * cos]
  })
}

function inside([x, y]: P, ring: P[]): boolean {
  let odd = false
  ring.forEach(([ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length]
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) odd = !odd
  })
  return odd
}

/** Each outline followed by its holes, in a unit square centred on 0. */
function polygons(contours: P[][]): P[][][] {
  const depth = contours.map(c => contours.filter(o => o !== c && inside(c[0], o)).length)
  const scale = ([x, y]: P): P => [Number((x / 256 - 0.5).toFixed(4)), Number((y / 256 - 0.5).toFixed(4))]
  const clean = (ring: P[]) => ring.map(scale).filter((p, i, all) => {
    const next = all[(i + 1) % all.length]
    return p[0] !== next[0] || p[1] !== next[1]
  })
  return contours.flatMap((outer, i) => {
    if (depth[i] % 2) return []
    const holes = contours.filter((c, j) => depth[j] === depth[i] + 1 && inside(c[0], outer))
    return [[outer, ...holes].map(clean)]
  })
}

const icons = Object.fromEntries(Object.entries(ICONS).map(([name, Icon]) => {
  const svg = renderToStaticMarkup(createElement(Icon, { weight: 'fill' }))
  const paths = [...svg.matchAll(/ d="([^"]+)"/g)]
  if (!paths.length || /<(circle|rect|line|poly)/.test(svg)) throw new Error(`${name} isn't made of paths only`)
  return [name, paths.flatMap(p => polygons(flatten(p[1])))]
}))
const json = JSON.stringify(icons) + '\n'
writeFileSync(path.resolve(import.meta.dirname, '../src/assets/icons.json'), json)
console.log(`${Object.keys(icons).length} icons, ${(json.length / 1024).toFixed(0)} KB`)
