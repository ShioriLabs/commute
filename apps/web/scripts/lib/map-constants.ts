/*
 * Hardcoded copies of points.json / manifest values (kept out of the bundle on
 * purpose) that tests hold in sync. Rewrites them from the data after a re-tile.
 */

import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { MapPoint } from './map-points-refit'

export interface ConstantChange { file: string, what: string, from: string, to: string }

const mid = (p: MapPoint) => [(p.ax + p.bx) / 2, (p.ay + p.by) / 2]

export function syncConstants(
  webRoot: string,
  before: MapPoint[],
  after: MapPoint[],
  preview: { w: number, h: number }
): { changes: ConstantChange[], missing: string[] } {
  const changes: ConstantChange[] = []
  const missing: string[] = []
  const camera = path.join(webRoot, 'utils', 'map-morph-camera.ts')
  const order = path.join(webRoot, 'utils', 'map-skeleton-order.ts')

  const edit = (file: string, what: string, re: RegExp, to: string) => {
    const src = readFileSync(file, 'utf8')
    const m = re.exec(src)
    if (!m) {
      missing.push(`${path.basename(file)}: ${what}`)
      return
    }
    if (m[0] === to) return
    writeFileSync(file, src.replace(re, to))
    changes.push({ file, what, from: m[0], to })
  }

  const mri = after.find(p => p.id === 'KCI-MRI')
  if (mri) {
    edit(camera, 'FDTJ_ANCHOR_X', /export const FDTJ_ANCHOR_X = .*/, `export const FDTJ_ANCHOR_X = (${mri.ax} + ${mri.bx}) / 2`)
    edit(camera, 'FDTJ_ANCHOR_Y', /export const FDTJ_ANCHOR_Y = .*/, `export const FDTJ_ANCHOR_Y = (${mri.ay} + ${mri.by}) / 2`)
  }
  edit(camera, 'FDTJ_PREVIEW_W', /export const FDTJ_PREVIEW_W = .*/, `export const FDTJ_PREVIEW_W = ${preview.w}`)
  edit(camera, 'FDTJ_PREVIEW_H', /export const FDTJ_PREVIEW_H = .*/, `export const FDTJ_PREVIEW_H = ${preview.h}`)

  // FDTJ_SPAWNS hold point midpoints verbatim: swap any whose point moved.
  const old = new Map(before.map(p => [p.id, p]))
  let src = readFileSync(order, 'utf8')
  for (const p of after) {
    const o = old.get(p.id)
    if (!o) continue
    const [ox, oy] = mid(o)
    const [nx, ny] = mid(p)
    if (ox === nx && oy === ny) continue
    const from = `x: ${ox}, y: ${oy}`
    if (!src.includes(from)) continue
    const to = `x: ${nx}, y: ${ny}`
    src = src.split(from).join(to)
    changes.push({ file: order, what: `FDTJ_SPAWNS ${p.id}`, from, to })
  }
  writeFileSync(order, src)
  return { changes, missing }
}
