/*
 * Edition-to-edition palette shift. FDTJ re-exports from a different colour profile
 * every few editions (08c, 10), moving every hex far past COLOUR_TOLERANCE. Never
 * widen the tolerance; re-read the constants: pair strokes by position, not colour.
 */

import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

interface Corridor { w: number, c: string, pts: number[][] }

export interface PaletteShift {
  /** old hex -> new hex, only where they differ. */
  mapping: Map<string, string>
  conflicts: string[]
  pairs: number
}

const PAIR_DIST = 40
const MIN_SHARE = 0.8

function centroid(pts: number[][]): [number, number] {
  let x = 0
  let y = 0
  for (const p of pts) {
    x += p[0]
    y += p[1]
  }
  return [x / pts.length, y / pts.length]
}

export function pairPalette(before: Corridor[], after: Corridor[]): PaletteShift {
  const votes = new Map<string, Map<string, number>>()
  const afterC = after.map(c => ({ c, at: centroid(c.pts) }))
  let pairs = 0
  for (const o of before) {
    const [ox, oy] = centroid(o.pts)
    let best: { c: Corridor, d: number } | null = null
    for (const n of afterC) {
      if (Math.abs(n.c.w - o.w) > 1.5) continue
      const d = Math.hypot(n.at[0] - ox, n.at[1] - oy)
      if (d <= PAIR_DIST && (!best || d < best.d)) best = { c: n.c, d }
    }
    if (!best) continue
    pairs++
    const from = o.c.toUpperCase()
    const to = best.c.c.toUpperCase()
    if (!votes.has(from)) votes.set(from, new Map())
    votes.get(from)!.set(to, (votes.get(from)!.get(to) ?? 0) + 1)
  }

  const mapping = new Map<string, string>()
  const conflicts: string[] = []
  const claimed = new Map<string, string>()
  for (const [from, tally] of votes) {
    const total = [...tally.values()].reduce((a, b) => a + b, 0)
    const [to, n] = [...tally].sort((a, b) => b[1] - a[1])[0]
    if (n / total < MIN_SHARE) {
      conflicts.push(`${from} splits: ${[...tally].map(([h, k]) => `${h}x${k}`).join(' ')}`)
      continue
    }
    const prior = claimed.get(to)
    if (prior) {
      conflicts.push(`${prior} and ${from} both became ${to}`)
      continue
    }
    claimed.set(to, from)
    if (to !== from) mapping.set(from, to)
  }
  return { mapping, conflicts, pairs }
}

/** Source files that may embed artwork hexes: map-*.ts(x) under app/ and utils/. */
export function paletteFiles(webRoot: string): string[] {
  const out: string[] = []
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (/^map-.*\.tsx?$/.test(e.name)) out.push(p)
    }
  }
  walk(path.join(webRoot, 'app'))
  walk(path.join(webRoot, 'utils'))
  return out
}

/** One pass, so A->B, B->C cannot chain. Keeps each literal's case. Returns rewritten files. */
export function rewriteHexes(files: string[], mapping: Map<string, string>): { file: string, count: number }[] {
  if (mapping.size === 0) return []
  const re = new RegExp(`#(${[...mapping.keys()].map(h => h.slice(1)).join('|')})\\b`, 'gi')
  const out: { file: string, count: number }[] = []
  for (const file of files) {
    const src = readFileSync(file, 'utf8')
    let count = 0
    const next = src.replace(re, (hit) => {
      const to = mapping.get(hit.toUpperCase())!
      count++
      return hit === hit.toLowerCase() ? to.toLowerCase() : to
    })
    if (count) {
      writeFileSync(file, next)
      out.push({ file, count })
    }
  }
  return out
}
