import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { MAP_LOOKS } from './map-dark'
import { darkenSvg } from './map-dark-svg'

const TILE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'maps', 'fdtj')
const manggarai = readFileSync(path.join(TILE_DIR, 'tile-4-4.svg'), 'utf8')
const dark = MAP_LOOKS.dark!

const svg = (body: string) => `<svg>${body}</svg>`
const line = (color: string, width = 20) => `<path fill="none" stroke-width="${width}" stroke="${color}" stroke-opacity="1" d="M 3000 3000 L 3400 3000 "/>`

describe('darkenSvg', () => {
  it('prints white as paper and black as ink', () => {
    const out = darkenSvg(svg('<path fill="rgb(100%, 100%, 100%)" d="M 3000 3000 L 3001 3001 "/><path fill="rgb(0%, 0%, 0%)" d="M 3000 3000 L 3001 3001 "/>'), dark)
    expect(out).toContain('fill="rgb(16.47%, 17.25%, 18.82%)"')
    expect(out).not.toContain('rgb(0%, 0%, 0%)')
  })

  it('leaves masks and the title bar alone', () => {
    const source = svg('<defs><mask><path fill="rgb(100%, 100%, 100%)" d="M 0 0 "/></mask></defs><path fill="rgb(0%, 0%, 0%)" d="M 100 100 L 200 200 "/>')
    expect(darkenSvg(source, dark)).toBe(source)
  })

  it('edges dark lines up close only, and bright ones never', () => {
    const navy = svg(line('rgb(18%, 19%, 45%)'))
    expect(darkenSvg(navy, dark).match(/<path/g)).toHaveLength(2)
    expect(darkenSvg(navy, dark, true).match(/<path/g)).toHaveLength(1)
    expect(darkenSvg(svg(line('rgb(93%, 15%, 20%)')), dark).match(/<path/g)).toHaveLength(1)
  })

  it('puts one edge under all of a line drawn in pieces', () => {
    const out = darkenSvg(svg(line('rgb(18%, 19%, 45%)') + line('rgb(18%, 19%, 45%)')), dark)
    const widths = [...out.matchAll(/stroke-width="([\d.]+)"/g)].map(m => +m[1])
    expect(widths).toEqual([22.8, 22.8, 20, 20])
  })

  it('keeps a real tile well formed', () => {
    const out = darkenSvg(manggarai, dark)
    const depth = [...out.matchAll(/<(\/?)[\w:]+[^>]*?(\/?)>/g)].reduce((n, m) => n + (m[1] ? -1 : m[2] ? 0 : 1), 0)
    expect(depth).toBe(0)
    expect(out).toContain('<circle')
    expect(out).not.toMatch(/NaN|undefined|Infinity/)
  })
})
