/*
 * Colour regression: opens every scenario and records what it looks like, so a
 * refactor of the colours can prove it changed nothing. The clock is frozen and
 * the API replayed from the recording, so live departures don't show up as
 * differences. Needs the web dev server (:5173), and the API (:3000) to record.
 *
 *   pnpm test:theme --record /tmp/theme-light
 *   pnpm test:theme --compare /tmp/theme-light [--only station] [--viewport phone] [--jobs 6] [--theme dark]
 *
 * --compare writes what differs, with side-by-side pictures, to <dir>/diff.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium, type Browser } from 'playwright'
import sharp from 'sharp'
import { newContext, openScenario, SCENARIOS, type Scenario, type Viewport } from './lib/scenarios'

const BASE = process.env.THEME_BASE_URL ?? 'http://localhost:5173'
const API_REQUESTS = /^https?:\/\/(localhost:3000|api\.commute\.shiorilabs\.id)\//
// Per channel, 0-255: color-mix() rounds differently from the hex it replaces.
const CHANNEL_TOLERANCE = 2
// Antialiasing on a few edges isn't a colour change.
const PIXEL_LIMIT = 40
const MAX_SHOWN = 6
// Pages open at once: most of a run is waiting for motion to settle.
const JOBS = 6

type Colours = Record<string, Record<string, [number, number, number, number]>>

// Runs in the page as source text. Every visible element by its place in the tree, with the
// colours it paints, premultiplied so a nearly clear colour's rounding doesn't count.
const COLLECT = `() => {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const cache = new Map()
  const rgba = colour => {
    if (cache.has(colour)) return cache.get(colour)
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = '#000'
    ctx.fillStyle = colour
    ctx.fillRect(0, 0, 1, 1)
    const d = ctx.getImageData(0, 0, 1, 1).data
    const value = [0, 1, 2].map(i => Math.round(d[i] * d[3] / 255)).concat(d[3])
    cache.set(colour, value)
    return value
  }
  const pathOf = element => {
    const parts = []
    for (let node = element; node && node !== document.documentElement; node = node.parentElement) {
      parts.unshift(node.tagName.toLowerCase() + ':' + [...node.parentElement.children].indexOf(node))
    }
    return parts.join('>') || 'html'
  }
  const out = {}
  for (const element of [document.documentElement, document.body, ...document.body.querySelectorAll('*')]) {
    if (element.closest('script,style,noscript,[data-dev-only],iframe')) continue
    const box = element.getBoundingClientRect()
    if (!box.width || !box.height) continue
    const style = getComputedStyle(element)
    const colours = { text: rgba(style.color), background: rgba(style.backgroundColor) }
    for (const side of ['Top', 'Bottom', 'Left', 'Right']) {
      if (parseFloat(style['border' + side + 'Width'])) colours['border' + side] = rgba(style['border' + side + 'Color'])
    }
    if (element instanceof SVGElement) {
      if (style.fill.startsWith('url') === false && style.fill !== 'none') colours.fill = rgba(style.fill)
      if (style.stroke.startsWith('url') === false && style.stroke !== 'none') colours.stroke = rgba(style.stroke)
    }
    out[pathOf(element)] = colours
  }
  return out
}`

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 ? process.argv[index + 1] : undefined
}

async function capture(browser: Browser, scenario: Scenario, viewport: Viewport, har: string, now: Date, record: boolean) {
  const context = await newContext(browser, viewport, scenario, now, arg('theme'))
  try {
    await context.routeFromHAR(har, { url: API_REQUESTS, update: record, updateContent: 'embed', updateMode: 'minimal', notFound: 'abort' })
    await context.clock.setFixedTime(now)
    const page = await context.newPage()
    await openScenario(context, page, scenario, viewport, BASE)
    // The map's debug panel shows live figures, and its camera lands a fraction of a pixel
    // differently each time. The artwork itself is drawn from tiles, not from the theme.
    await page.addStyleTag({ content: '[data-dev-only], canvas { visibility: hidden !important }' })
    const colours = await page.evaluate(`(${COLLECT})()`) as Colours
    const picture = await page.screenshot({ animations: 'disabled', caret: 'hide' })
    return { colours, picture }
  } finally {
    // Writes the recording.
    await context.close()
  }
}

function compareColours(before: Colours, after: Colours): string[] {
  const problems: string[] = []
  const missing = Object.keys(before).filter(path => !after[path]).length
  const added = Object.keys(after).filter(path => !before[path]).length
  if (missing || added) problems.push(`elements: ${missing} gone, ${added} new`)
  for (const [path, colours] of Object.entries(before)) {
    for (const [kind, was] of Object.entries(colours)) {
      const is = after[path]?.[kind]
      if (is && was.some((channel, i) => Math.abs(channel - is[i]!) > CHANNEL_TOLERANCE)) problems.push(`${kind} ${was.join(',')} → ${is.join(',')} at ${path.split('>').slice(-5).join('>')}`)
    }
  }
  return problems
}

async function comparePictures(before: Buffer, after: Buffer, out: string): Promise<string[]> {
  const [a, b] = await Promise.all([before, after].map(png => sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })))
  if (a!.info.width !== b!.info.width || a!.info.height !== b!.info.height) return ['picture: size changed']
  let changed = 0
  let worst = 0
  const mask = Buffer.alloc(a!.data.length, 255)
  for (let i = 0; i < a!.data.length; i += 3) {
    const delta = Math.max(...[0, 1, 2].map(c => Math.abs(a!.data[i + c]! - b!.data[i + c]!)))
    if (delta <= CHANNEL_TOLERANCE) continue
    changed++
    worst = Math.max(worst, delta)
    mask.fill(0, i, i + 3)
  }
  if (changed <= PIXEL_LIMIT) return []
  const { width, height } = a!.info
  await sharp({ create: { width: width * 3, height, channels: 3, background: '#fff' } })
    .composite([
      { input: before, left: 0, top: 0 },
      { input: after, left: width, top: 0 },
      { input: await sharp(mask, { raw: { width, height, channels: 3 } }).png().toBuffer(), left: width * 2, top: 0 }
    ])
    .png()
    .toFile(out)
  return [`picture: ${changed} pixels differ, by up to ${worst} (${out})`]
}

async function main() {
  const record = arg('record')
  const target = record ?? arg('compare')
  if (!target) {
    console.error('usage: theme-regression --record <dir> | --compare <dir>')
    process.exit(2)
  }
  const dir = resolve(target)
  const diff = `${dir}/diff`
  if (!record) rmSync(diff, { recursive: true, force: true })
  mkdirSync(record ? dir : diff, { recursive: true })
  const clockFile = `${dir}/now.txt`
  // Re-recording a few scenarios keeps the clock the rest were recorded at.
  const now = existsSync(clockFile) ? new Date(readFileSync(clockFile, 'utf8')) : new Date()
  if (record) writeFileSync(clockFile, now.toISOString())

  const only = arg('only')
  const onlyViewport = arg('viewport')
  const browser = await chromium.launch()
  const queue = SCENARIOS
    .filter(({ name }) => !only || name.includes(only))
    .flatMap(scenario => scenario.viewports.filter(v => !onlyViewport || v === onlyViewport).map(viewport => ({ scenario, viewport })))
  const total = queue.length
  let failed = 0

  const attempt = async (name: string, { scenario, viewport }: typeof queue[number]): Promise<string[]> => {
    try {
      const { colours, picture } = await capture(browser, scenario, viewport, `${dir}/${name}.har`, now, !!record)
      if (record) {
        writeFileSync(`${dir}/${name}.json`, JSON.stringify(colours))
        writeFileSync(`${dir}/${name}.png`, picture)
        return []
      }
      return [
        ...await comparePictures(readFileSync(`${dir}/${name}.png`), picture, `${diff}/${name}.png`),
        ...compareColours(JSON.parse(readFileSync(`${dir}/${name}.json`, 'utf8')) as Colours, colours)
      ]
    } catch (error) {
      return [(error as Error).message.split('\n')[0]!]
    }
  }

  const check = async (item: typeof queue[number]) => {
    const name = `${item.scenario.name.replace(/\//g, '-')}.${item.viewport}`
    let problems = await attempt(name, item)
    // Now and then a card settles a pixel off. A changed colour is still changed the second time.
    if (problems.length) problems = await attempt(name, item)
    if (problems.length) failed++
    const more = problems.length > MAX_SHOWN ? [`and ${problems.length - MAX_SHOWN} more`] : []
    console.log([`${problems.length ? '✗' : '✓'} ${name}`, ...[...problems.slice(0, MAX_SHOWN), ...more].map(line => `    ${line}`)].join('\n'))
  }

  try {
    await Promise.all(Array.from({ length: Number(arg('jobs') ?? JOBS) }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) await check(next)
    }))
  } finally {
    await browser.close()
  }
  console.log(`${total - failed} of ${total} ${record ? 'recorded' : 'unchanged'}`)
  if (failed) process.exit(1)
}

void main()
