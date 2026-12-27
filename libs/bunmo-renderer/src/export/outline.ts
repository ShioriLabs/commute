import type { Font } from 'opentype.js'
import type { Point } from '../model/types'
import type { Shape } from '../scene/build-scene'
import { WHITE } from '../scene/style'
import { haloRuns, layoutText, type FontName } from '../scene/text'

/** Path steps, all in absolute map units. */
export type Step =
  | ['M' | 'L', number, number]
  | ['C', number, number, number, number, number, number]
  | ['Q', number, number, number, number]
  | ['Z']

/** One painted path. A filled one with a stroke grows by half its width. */
export interface Outline {
  steps: Step[]
  /** Holes are cut by the even-odd rule, except in letters, whose parts may overlap. */
  rule: 'evenodd' | 'nonzero'
  fill?: string
  stroke?: { color: string, width: number, cap: 'round' | 'butt' }
}

export type Fonts = Record<FontName, Font>

const polygon = (points: Point[]): Step[] => [...polyline(points), ['Z']]
const polyline = (points: Point[]): Step[] => points.map(({ x, y }, i) => [i ? 'L' : 'M', x, y])

// How far a cubic's handles reach to follow a quarter circle.
const QUARTER = 0.5522847498

function circle({ x, y }: Point, r: number): Step[] {
  const k = r * QUARTER
  return [
    ['M', x + r, y],
    ['C', x + r, y + k, x + k, y + r, x, y + r],
    ['C', x - k, y + r, x - r, y + k, x - r, y],
    ['C', x - r, y - k, x - k, y - r, x, y - r],
    ['C', x + k, y - r, x + r, y - k, x + r, y],
    ['Z']
  ]
}

function letters(s: Extract<Shape, { kind: 'text' }>, font: Font): Step[] {
  const k = s.size / font.unitsPerEm
  const [cos, sin] = [Math.cos(s.angle ?? 0), Math.sin(s.angle ?? 0)]
  const steps: Step[] = []
  // Positions come from the same layout as the screen, so both space letters alike.
  for (const { char, x: pen } of layoutText(s.text, s.font, s.size).pens) {
    const at = (x: number, y: number): [number, number] => {
      const [u, v] = [pen + x * k, -y * k]
      return [s.at.x + u * cos - v * sin, s.at.y + u * sin + v * cos]
    }
    for (const c of font.charToGlyph(char).path.commands) {
      if (c.type === 'Z') steps.push(['Z'])
      else if (c.type === 'C') steps.push(['C', ...at(c.x1, c.y1), ...at(c.x2, c.y2), ...at(c.x, c.y)])
      else if (c.type === 'Q') steps.push(['Q', ...at(c.x1, c.y1), ...at(c.x, c.y)])
      else steps.push([c.type, ...at(c.x, c.y)])
    }
  }
  return steps
}

/** The scene as plain paths, for formats that have no notion of our shapes. */
export function outlines(shapes: Shape[], fonts: Fonts): Outline[] {
  const paint = (s: Exclude<Shape, { kind: 'text' }>): Outline[] => {
    if (s.kind === 'stroke') return [{ steps: polyline(s.points), rule: 'evenodd', stroke: { color: s.color, width: s.width, cap: s.flat ? 'butt' : 'round' } }]
    if (s.kind === 'fill') {
      return [{
        steps: [s.points, ...s.holes ?? []].flatMap(polygon),
        rule: 'evenodd',
        fill: s.color,
        ...s.radius && { stroke: { color: s.color, width: s.radius * 2, cap: 'round' } }
      }]
    }
    if (!s.inner) return [{ steps: circle(s.at, s.radius), rule: 'evenodd', fill: s.color }]
    return [{ steps: circle(s.at, (s.radius + s.inner) / 2), rule: 'evenodd', stroke: { color: s.color, width: s.radius - s.inner, cap: 'butt' } }]
  }
  return haloRuns(shapes).flatMap((run): Outline[] => {
    if (!Array.isArray(run)) return paint(run)
    const drawn = run.map(s => ({ s, steps: letters(s, fonts[s.font]) })).filter(({ steps }) => steps.length)
    return [
      ...drawn.filter(({ s }) => s.halo).map(({ s, steps }): Outline => ({ steps, rule: 'nonzero', fill: WHITE, stroke: { color: WHITE, width: s.halo * 2, cap: 'round' } })),
      ...drawn.map(({ s, steps }): Outline => ({ steps, rule: 'nonzero', fill: s.color }))
    ]
  })
}
