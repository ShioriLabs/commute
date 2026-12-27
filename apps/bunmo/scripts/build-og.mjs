/**
 * Draws the link preview, public/og.png: a train and a bus in place of "bun", after the PASMO card.
 * Run it with `pnpm build:og`.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { Resvg } from '@resvg/resvg-js'

const file = path => new URL(`../${path}`, import.meta.url)

const INK = '#78B41E'
const BAND = '#4F7F14'

/** `#` is the body, `=` the window band and `.` empty. The CLI-125, from Commute's best car drawing. */
const TRAIN = [
  '............#######..............',
  '................#................',
  '...............#.................',
  '...##############################',
  '.################################',
  '.################################',
  '.##==============================',
  '###=..====.......=====.......====',
  '###=..====.......=====.......====',
  '###...====.......=====.......====',
  '##=...====.......=====.......====',
  '##===============================',
  '##===============================',
  '#################################',
  '#################################',
  '.################################',
  '....#######............#######...',
  '.....##.##..............##.##....'
]

/** A Metrotrans low-floor electric bus, traced from a photo. */
const BUS = [
  '.................................',
  '.................................',
  '.................................',
  '.###############################.',
  '#################################',
  '#================================',
  '#=..=.==.....==..=..==....=....==',
  '#=..=.==.....==..=..==....=....==',
  '#=..=.==.....==..=..==....=....==',
  '#=..=.==.....==..=..==....=....==',
  '#=..=.=========..=..=============',
  '#=..=.=#.....#=..=..=###.....####',
  '#=..=.=..###..=..=..=##..###..###',
  '#=..=.=.#####.=..=..=##.#####.###',
  '#======.##.##.=======##.##.##.###',
  '.######.#####.#########.#####.##.',
  '.........###.............###.....',
  '.................................'
]

/** The logo's letters: b, u, n, m, o and the two parts of the exclamation mark. */
const letters = [...readFileSync(file('src/assets/bunmo.svg'), 'utf8').matchAll(/<g>\s*<path d="([^"]+)"/g)].map(match => match[1])
const MO = 3

/** Where a pixel lands on the logo's slanted grid. The art starts one row below its top. */
const at = (x, y) => `${(6.848 + x * 3.5534 - y * 0.248).toFixed(2)} ${(6.9531 - x * 0.1241 + y * 3.5469).toFixed(2)}`

/** One shape per run of pixels, slightly tall so no gaps show between rows. */
function pixels(art, mark) {
  return art.flatMap((row, y) => [...row.matchAll(new RegExp(`${mark}+`, 'g'))].map(({ index, 0: run }) => {
    const end = index + run.length
    return `M${at(index, y)}L${at(end, y)}L${at(end, y + 1.04)}L${at(index, y + 1.04)}Z`
  })).join('')
}

const word = (y, content) => `<g transform="translate(96 ${y}) scale(2.16)">${content}</g>`
const spell = from => letters.slice(from).map(d => `<path d="${d}"/>`).join('')
const vehicle = art => `<path d="${pixels(art, '#')}"/><path fill="${BAND}" d="${pixels(art, '=')}"/>`

const icon = readFileSync(file('src/assets/icon/16.png')).toString('base64')

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
  <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse"><circle cx="20" cy="20" r="1.7" fill="#C9CCD1"/></pattern>
  <rect width="1200" height="630" fill="#FFF"/>
  <rect width="1200" height="630" fill="url(#grid)"/>
  <g fill="${INK}">
    ${word(72, vehicle(TRAIN) + spell(MO))}
    ${word(252, vehicle(BUS) + spell(MO))}
    ${word(432, spell(0))}
  </g>
  <image x="800" y="171" width="288" height="288" image-rendering="optimizeSpeed" href="data:image/png;base64,${icon}"/>
  <rect x="854" y="225" width="180" height="18" fill="#E9FBC8"/>
</svg>`

writeFileSync(file('public/og.png'), new Resvg(svg).render().asPng())
