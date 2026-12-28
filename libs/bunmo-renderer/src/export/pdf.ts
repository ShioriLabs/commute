import type { Bounds } from '../scene/build-scene'
import type { Outline, Step } from './outline'

/** The longest page side PDF readers agree on, in points. */
const LONGEST = 14400

const n = (v: number) => String(Math.round(v * 1000) / 1000)
const rgb = (color: string) => [1, 3, 5].map(i => n(parseInt(color.slice(i, i + 2), 16) / 255)).join(' ')

/** PDF only has cubic curves. */
function cubic(x: number, y: number, [, x1, y1, x2, y2]: Extract<Step, ['Q', ...unknown[]]>): Extract<Step, ['C', ...unknown[]]> {
  return ['C', x + (x1 - x) * 2 / 3, y + (y1 - y) * 2 / 3, x2 + (x1 - x2) * 2 / 3, y2 + (y1 - y2) * 2 / 3, x2, y2]
}

async function deflate(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** A one-page PDF holding only paths, a map unit to the point. */
export async function toPdf(paths: Outline[], page: Bounds, title: string): Promise<Uint8Array<ArrayBuffer>> {
  const [width, height] = [page.maxX - page.minX, page.maxY - page.minY]
  const scale = Math.min(1, LONGEST / Math.max(width, height))
  // PDF counts upwards from the bottom left.
  const lines = [`${n(scale)} 0 0 ${n(-scale)} ${n(-page.minX * scale)} ${n(page.maxY * scale)} cm`, '1 j']
  if (scale < 1) lines[0] = lines[0].replace(/^\S+ 0 0 \S+/, `${scale.toFixed(8)} 0 0 ${(-scale).toFixed(8)}`)
  for (const { steps, rule, fill, stroke } of paths) {
    if (fill) lines.push(`${rgb(fill)} rg`)
    if (stroke) lines.push(`${rgb(stroke.color)} RG ${n(stroke.width)} w ${stroke.cap === 'round' ? 1 : 0} J`)
    let [x, y] = [0, 0]
    for (const step of steps) {
      if (step[0] === 'Z') {
        lines.push('h')
        continue
      }
      const [kind, ...at] = step[0] === 'Q' ? cubic(x, y, step) : step
      lines.push(`${at.map(n).join(' ')} ${{ M: 'm', L: 'l', C: 'c' }[kind]}`)
      ;[x, y] = at.slice(-2)
    }
    const star = rule === 'evenodd' ? '*' : ''
    lines.push(fill ? (stroke ? `B${star}` : `f${star}`) : 'S')
  }
  const content = await deflate(lines.join('\n'))
  const name = [...`\uFEFF${title}`].flatMap(c => c.split('')).map(c => c.charCodeAt(0).toString(16).padStart(4, '0')).join('')

  const encoder = new TextEncoder()
  const parts: Uint8Array[] = []
  const offsets: number[] = []
  let length = 0
  const put = (part: string | Uint8Array) => {
    const bytes = typeof part === 'string' ? encoder.encode(part) : part
    parts.push(bytes)
    length += bytes.length
  }
  const object = (...body: (string | Uint8Array)[]) => {
    offsets.push(length)
    put(`${offsets.length} 0 obj\n`)
    body.forEach(put)
    put('\nendobj\n')
  }
  put('%PDF-1.4\n')
  object('<< /Type /Catalog /Pages 2 0 R >>')
  object('<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
  object(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(width * scale)} ${n(height * scale)}] /Resources << >> /Contents 4 0 R >>`)
  object(`<< /Length ${content.length} /Filter /FlateDecode >>\nstream\n`, content, '\nendstream')
  object(`<< /Title <${name}> /Creator (bunmo!) >>`)
  const start = length
  put(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`)
  put(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${start}\n%%EOF\n`)

  const file = new Uint8Array(length)
  let at = 0
  for (const part of parts) {
    file.set(part, at)
    at += part.length
  }
  return file
}
