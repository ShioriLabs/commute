import { initWasm, Resvg } from '@resvg/resvg-wasm'
// Bundled as a WebAssembly.Module via the wrangler CompiledWasm rule (see wrangler.toml).
import resvgWasm from '@resvg/resvg-wasm/index_bg.wasm'
import { FONT_BYTES } from './assets/font'
import { CARD_TEMPLATE } from './assets/og-template'
import { ROUNDEL_FONTS } from './assets/roundel-fonts'
import { getForegroundColor } from '../../web/utils/colors'

// initWasm must run exactly once per isolate (it throws if called twice). Guard
// with a module-level promise, mirroring the cachedGraph pattern in the api
// worker's fares route.
let wasmReady: Promise<void> | null = null
function ensureWasm(): Promise<void> {
  if (!wasmReady) {
    wasmReady = initWasm(resvgWasm as WebAssembly.Module)
  }
  return wasmReady
}

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

const PINK = '#F55875'
const INK = '#0F172A'
// WhatsApp's compose box crops about 110px off each side.
const LEFT = 120
const WIDTH = 1200 - LEFT * 2

const FONT = {
  fontBuffers: [FONT_BYTES, ...ROUNDEL_FONTS],
  loadSystemFonts: false,
  defaultFontFamily: 'Plus Jakarta Sans'
}

const text = (x: number, y: number, size: number, content: string, spacing = 0) =>
  `<text letter-spacing="${spacing}" x="${x}" y="${y}" font-size="${size}" fill="${PINK}" font-family="Plus Jakarta Sans" font-weight="bold">${xmlEscape(content)}</text>`

function widthOf(content: string, size: number): number {
  const box = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="4000" height="200">${text(0, 150, size, content)}</svg>`, { font: FONT }).getBBox()
  return box ? box.x + box.width : 0
}

const fit = (content: string, size: number, room: number) => Math.floor(size * Math.min(1, room / widthOf(content, size)))

// Phosphor's filled ArrowCircleRight, as in the app's folded pair.
const ARROW = 'M128,24A104,104,0,1,0,232,128,104.11,104.11,0,0,0,128,24Zm45.66,109.66-32,32a8,8,0,0,1-11.32-11.32L148.69,136H88a8,8,0,0,1,0-16h60.69l-18.35-18.34a8,8,0,0,1,11.32-11.32l32,32A8,8,0,0,1,173.66,133.66Z'

const stationName = (x: number, y: number, name: string) => text(x, y, fit(name, 64, LEFT + WIDTH - x), name)

export interface ChainLine {
  operator: string
  code: string
  color: string
}

// The trip card's RideChain and LineRoundel (apps/web), its 24px roundel at 64px.
const ROUNDEL = 64
const UNIT = ROUNDEL / 24
const CARET = 'M184.49,136.49l-80,80a12,12,0,0,1-17-17L159,128,87.51,56.49a12,12,0,1,1,17-17l80,80A12,12,0,0,1,184.49,136.49Z'
const PLANE = 'M240,136v32a8,8,0,0,1-8,8,7.61,7.61,0,0,1-1.57-.16L156,161v23.73l17.66,17.65A8,8,0,0,1,176,208v24a8,8,0,0,1-11,7.43l-37-14.81L91,239.43A8,8,0,0,1,80,232V208a8,8,0,0,1,2.34-5.66L100,184.69V161L25.57,175.84A7.61,7.61,0,0,1,24,176a8,8,0,0,1-8-8V136a8,8,0,0,1,4.42-7.16L100,89.06V44a28,28,0,0,1,56,0V89.06l79.58,39.78A8,8,0,0,1,240,136Z'

const icon = (x: number, cy: number, size: number, fill: string, d: string) =>
  `<path transform="translate(${x} ${cy - size / 2}) scale(${size / 256})" fill="${fill}" d="${d}"/>`

const signText = (cx: number, cy: number, size: number, fill: string, family: string, content: string) =>
  `<text text-anchor="middle" x="${cx}" y="${cy + size * 0.36}" font-size="${size}" fill="${fill}" font-family="${family}" font-weight="bold">${xmlEscape(content)}</text>`

/** JakLingko's signs: a bus is a filled circle, a rail line a white face in a ring. */
function roundel(x: number, cy: number, { operator, code, color }: ChainLine): string {
  const cx = x + ROUNDEL / 2
  const bus = operator === 'TJ'
  const ring = 3.5 * UNIT
  const ink = bus && getForegroundColor(color) === 'LIGHT' ? '#FFFFFF' : INK
  const face = bus
    ? `<circle cx="${cx}" cy="${cy}" r="${ROUNDEL / 2}" fill="${color}"/>`
    : `<circle cx="${cx}" cy="${cy}" r="${(ROUNDEL - ring) / 2}" fill="#FFFFFF" stroke="${color}" stroke-width="${ring}"/>`
  if (operator === 'APCGK') return face + icon(cx - 6 * UNIT, cy, 12 * UNIT, ink, PLANE)
  return face + (code.length > 1
    ? signText(cx, cy, 10 * UNIT, ink, 'PT Sans Narrow', code)
    : signText(cx, cy, 12.5 * UNIT, ink, 'PT Sans', code))
}

/** The lines ridden, in order; lines sharing a track are one chip. */
function rideChain(left: number, cy: number, chain: ChainLine[][]): { svg: string, right: number } {
  const parts: string[] = []
  let x = left
  chain.forEach((lines, i) => {
    if (i > 0) {
      parts.push(icon(x, cy, 12 * UNIT, PINK, CARET))
      x += 16 * UNIT
    }
    const pad = lines.length > 1 ? 2 * UNIT : 0
    const slash = 9 * UNIT
    if (pad) {
      const width = lines.length * ROUNDEL + (lines.length - 1) * slash + pad * 2
      parts.push(`<rect x="${x}" y="${cy - ROUNDEL / 2 - pad}" width="${width}" height="${ROUNDEL + pad * 2}" rx="${ROUNDEL / 2 + pad}" fill="#FFFFFF" fill-opacity="0.8"/>`)
    }
    x += pad
    lines.forEach((line, j) => {
      if (j > 0) {
        parts.push(`<text text-anchor="middle" x="${x + slash / 2}" y="${cy + 4.5 * UNIT}" font-size="${12 * UNIT}" fill="#94A3B8" font-family="Plus Jakarta Sans" font-weight="bold">/</text>`)
        x += slash
      }
      parts.push(roundel(x, cy, line))
      x += ROUNDEL
    })
    x += pad + 4 * UNIT
  })
  return { svg: parts.join(''), right: x - 4 * UNIT }
}

/** Under the price: the chain, then the detail beside it. */
function detailRow(chain: ChainLine[][], detail: string | null): string {
  const cy = 424
  const { svg, right } = chain.length > 0 && chain.flat().length <= MAX_ROUNDELS
    ? rideChain(LEFT, cy, chain)
    : { svg: '', right: LEFT - 20 }
  const x = right + 20
  return svg + (detail ? text(x, cy + 13, fit(detail, 36, LEFT + WIDTH - x), detail) : '')
}

// More roundels than this and the price stands alone.
const MAX_ROUNDELS = 5

export interface FareCard {
  from: string
  to: string
  /** The lines of each ride, in order. */
  chain: ChainLine[][]
  /** "Rp14.000", or null when there is no fare to show. */
  price: string | null
  /** The small text under the price. */
  detail: string | null
}

function fareSvg({ from, to, chain, price, detail }: FareCard): string {
  const content = [
    stationName(LEFT, 98, from),
    // The icon's circle has a 24px margin in its 256px box.
    `<path transform="translate(${LEFT - 7} 120) scale(0.29)" fill="${chain[0]?.[0]?.color ?? PINK}" d="${ARROW}"/>`,
    stationName(LEFT + 78, 180, to),
    price ? text(LEFT - 6, 342, 144, price, -6) : text(LEFT, 320, 64, 'Cek Tarif Kagak Pake Ribet'),
    price ? detailRow(chain, detail) : ''
  ].join('\n')
  return cardSvg(content)
}

const riff = (y: number) => text(LEFT, y, 64, 'Kagak Pake Ribet')

export interface StopCard {
  /** "Cek Jadwal Stasiun" */
  heading: string
  name: string
  lines: ChainLine[]
}

function stopSvg({ heading, name, lines }: StopCard): string {
  const step = ROUNDEL + 4 * UNIT
  const most = Math.floor((WIDTH + 4 * UNIT) / step)
  const shown = lines.length > most ? lines.slice(0, most - 1) : lines
  const more = lines.length - shown.length
  return cardSvg([
    text(LEFT, 98, 64, heading),
    stationName(LEFT, 180, name),
    riff(262),
    ...shown.map((line, i) => roundel(LEFT + i * step, 350, line)),
    more > 0 ? text(LEFT + shown.length * step, 363, 36, `+${more}`) : ''
  ].join('\n'))
}

export interface LineCard {
  line: ChainLine
  name: string
}

function lineSvg({ line, name }: LineCard): string {
  const size = 144
  const x = LEFT + size + 28
  // A corridor is named after its two ends, so it reads as the app's folded pair.
  const [from = '', to] = name.split(' - ')
  const names = to
    ? stationName(x, 186, from)
    + `<path transform="translate(${x - 7} 208) scale(0.29)" fill="${line.color}" d="${ARROW}"/>`
    + stationName(x + 78, 268, to)
    : stationName(x, 227, name)
  return cardSvg([
    text(LEFT, 98, 64, 'Cek Rute'),
    `<g transform="translate(${LEFT} 204) scale(${size / ROUNDEL})">${roundel(0, 0, line)}</g>`,
    names,
    riff(364),
    `<rect y="598" width="1200" height="32" fill="${line.color}"/>`
  ].join('\n'), 0)
}

function cardSvg(content: string, logoY = 22): string {
  return CARD_TEMPLATE.replace('__LOGO_Y__', String(logoY)).replace('__CONTENT__', () => content)
}

async function render(svg: () => string): Promise<Uint8Array> {
  await ensureWasm()
  return new Resvg(svg(), { font: FONT, fitTo: { mode: 'width', value: 1200 } }).render().asPng()
}

export const renderFareCard = (card: FareCard) => render(() => fareSvg(card))
export const renderStopCard = (card: StopCard) => render(() => stopSvg(card))
export const renderLineCard = (card: LineCard) => render(() => lineSvg(card))
