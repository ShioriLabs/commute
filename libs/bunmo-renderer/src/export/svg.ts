import type { Bounds } from '../scene/build-scene'
import type { Outline, Step } from './outline'

const n = (v: number) => String(Math.round(v * 100) / 100)
const escape = (text: string) => text.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`)

/** Steps relative to the last point, which takes half the room. Rounded positions are tracked, so errors don't add up. */
function pathData(steps: Step[]): string {
  let [x, y, startX, startY] = [0, 0, 0, 0]
  const round = (v: number) => Math.round(v * 100)
  return steps.map(([kind, ...at]) => {
    if (kind === 'Z') {
      [x, y] = [startX, startY]
      return 'z'
    }
    const points = at.map((v, i) => n((round(v) - (i % 2 ? y : x)) / 100))
    ;[x, y] = [round(at[at.length - 2]), round(at[at.length - 1])]
    if (kind === 'M') [startX, startY] = [x, y]
    return kind.toLowerCase() + points.join(' ').replaceAll(' -', '-')
  }).join('')
}

export function toSvg(paths: Outline[], page: Bounds, title: string): string {
  const [width, height] = [n(page.maxX - page.minX), n(page.maxY - page.minY)]
  const drawn = paths.map(({ steps, rule, fill, stroke }) => {
    const line = stroke ? ` stroke="${stroke.color}" stroke-width="${n(stroke.width)}"${stroke.cap === 'butt' ? ' stroke-linecap="butt"' : ''}` : ''
    return `<path d="${pathData(steps)}" fill="${fill ?? 'none'}"${fill && rule === 'evenodd' ? ' fill-rule="evenodd"' : ''}${line}/>`
  })
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${n(page.minX)} ${n(page.minY)} ${width} ${height}">`,
    `<title>${escape(title)}</title>`,
    `<rect x="${n(page.minX)}" y="${n(page.minY)}" width="${width}" height="${height}" fill="#FFFFFF"/>`,
    '<g stroke-linecap="round" stroke-linejoin="round">',
    ...drawn,
    '</g>',
    '</svg>',
    ''
  ].join('\n')
}
