import { describe, expect, it } from 'vitest'
import { LINE_TERMINI } from './headways'
import {
  OBSERVED_GTFS_CAP_S,
  OBSERVED_GTFS_SCALE,
  OBSERVED_GTFS_SCALE_DIR,
  OBSERVED_META,
  OBSERVED_PROFILE_INTERP_S,
  OBSERVED_PROFILE_S,
  OBSERVED_STOP_FACTOR
} from './headways.observed'

// Catch a malformed `fit:headways` output before the planner reads it.
describe('generated observed headways', () => {
  it('has well-formed profile keys with plausible values', () => {
    const entries = Object.entries(OBSERVED_PROFILE_S)
    expect(entries.length).toBeGreaterThan(0)
    for (const [key, seconds] of entries) {
      const match = /^(WD|WE):(\d{1,2}):([^@]+)@([FR])$/.exec(key)
      expect(match, key).not.toBeNull()
      expect(Number(match![2])).toBeLessThanOrEqual(23)
      expect(seconds, key).toBeGreaterThanOrEqual(120)
      expect(seconds, key).toBeLessThanOrEqual(3600)
      expect(LINE_TERMINI[match![3]!], `${key} is not a TJ corridor`).toBeDefined()
    }
  })

  it('has interpolated cells that are well formed and never overlap a measured one', () => {
    for (const [key, seconds] of Object.entries(OBSERVED_PROFILE_INTERP_S)) {
      expect(key, key).toMatch(/^(WD|WE):\d{1,2}:[^@]+@[FR]$/)
      expect(OBSERVED_PROFILE_S[key], `${key} is both measured and interpolated`).toBeUndefined()
      expect(seconds, key).toBeGreaterThanOrEqual(120)
      expect(seconds, key).toBeLessThanOrEqual(3600)
    }
  })

  it('keeps every interpolated cell inside the range of its own line-direction\'s measured cells', () => {
    // Values can't leave the measured range; a unit mix-up would.
    const range = new Map<string, { min: number, max: number }>()
    for (const [key, seconds] of Object.entries(OBSERVED_PROFILE_S)) {
      const [dayType, , lineDir] = key.split(':') as [string, string, string]
      const id = `${dayType}:${lineDir}`
      const r = range.get(id) ?? { min: Infinity, max: -Infinity }
      range.set(id, { min: Math.min(r.min, seconds), max: Math.max(r.max, seconds) })
    }
    for (const [key, seconds] of Object.entries(OBSERVED_PROFILE_INTERP_S)) {
      const [dayType, , lineDir] = key.split(':') as [string, string, string]
      const r = range.get(`${dayType}:${lineDir}`)
      expect(r, `${key} has no measured cells to interpolate from`).toBeDefined()
      expect(seconds, key).toBeGreaterThanOrEqual(r!.min - 1)
      expect(seconds, key).toBeLessThanOrEqual(r!.max + 1)
    }
  })

  it('has well-formed stop factors for lines that have a profile', () => {
    const profiled = new Set(Object.keys(OBSERVED_PROFILE_S).map(k => k.split(':')[2]!.replace(/@[FR]$/, '')))
    for (const [key, factor] of Object.entries(OBSERVED_STOP_FACTOR)) {
      expect(key, key).toMatch(/^[^@]+@TJ-[^@]+@[FR]$/)
      expect(Number.isFinite(factor) && factor > 0, key).toBe(true)
      expect(profiled.has(key.slice(0, key.indexOf('@'))), `${key}: its line has no profile in any hour`).toBe(true)
    }
  })

  it('covers every column with a finite positive scale for each day type that has data', () => {
    const dayTypes = new Set(Object.keys(OBSERVED_PROFILE_S).map(k => k.slice(0, 2)))
    for (const dayType of dayTypes) {
      for (let hour = 0; hour < 24; hour++) {
        const scale = OBSERVED_GTFS_SCALE[`${dayType}:${hour}`]
        expect(scale, `${dayType}:${hour}`).toBeDefined()
        expect(Number.isFinite(scale) && scale! > 0, `${dayType}:${hour}`).toBe(true)
      }
    }
  })

  it('has a sane cap wherever there is a scale', () => {
    for (const id of Object.keys(OBSERVED_GTFS_SCALE)) {
      const cap = OBSERVED_GTFS_CAP_S[id]
      expect(cap, id).toBeDefined()
      expect(Number.isFinite(cap) && cap! >= 120, id).toBe(true)
    }
    for (const id of Object.keys(OBSERVED_GTFS_CAP_S)) expect(OBSERVED_GTFS_SCALE[id], `${id} has a cap but no scale`).toBeDefined()
  })

  it('only ever lengthens: every scale is at least 1, in both tables', () => {
    for (const [id, scale] of Object.entries(OBSERVED_GTFS_SCALE)) expect(scale, id).toBeGreaterThanOrEqual(1)
    for (const [id, scale] of Object.entries(OBSERVED_GTFS_SCALE_DIR)) expect(scale, id).toBeGreaterThanOrEqual(1)
  })

  it('has a directional scale for every column that has a pooled one', () => {
    for (const id of Object.keys(OBSERVED_GTFS_SCALE)) expect(OBSERVED_GTFS_SCALE_DIR[id], id).toBeDefined()
  })

  it('keeps every cap inside the bounds the rest of the file is clamped to', () => {
    for (const [id, cap] of Object.entries(OBSERVED_GTFS_CAP_S)) {
      expect(cap, id).toBeGreaterThanOrEqual(120)
      expect(cap, id).toBeLessThanOrEqual(3600)
    }
  })

  it('has stop factors that average about 1 within each line-direction', () => {
    // Catches an inverted or raw factor.
    const byLineDir = new Map<string, number[]>()
    for (const [key, factor] of Object.entries(OBSERVED_STOP_FACTOR)) {
      const lineDir = `${key.slice(0, key.indexOf('@'))}@${key.slice(-1)}`
      byLineDir.set(lineDir, [...(byLineDir.get(lineDir) ?? []), factor])
    }
    let checked = 0
    for (const [lineDir, factors] of byLineDir) {
      if (factors.length < 5) continue
      checked++
      const mean = factors.reduce((a, b) => a + b, 0) / factors.length
      expect(Math.abs(mean - 1), `${lineDir} mean ${mean.toFixed(2)}`).toBeLessThan(0.05)
    }
    expect(checked).toBeGreaterThan(0)
  })

  it('never interpolates into a column it recorded as rejected (guards a hand edit; the generator cannot produce this)', () => {
    const rejected = new Set<string>(OBSERVED_META.interpolationRejected)
    for (const key of Object.keys(OBSERVED_PROFILE_INTERP_S)) {
      const [dayType, hour] = key.split(':') as [string, string]
      expect(rejected.has(`${dayType}:${hour}`), key).toBe(false)
    }
  })

  it('keeps an interpolated cell within twice its larger measured neighbour', () => {
    // Interpolated cells must stay between their neighbours.
    const measured = new Map<string, Map<number, number>>()
    for (const [key, seconds] of Object.entries(OBSERVED_PROFILE_S)) {
      const [dayType, hour, lineDir] = key.split(':') as [string, string, string]
      const id = `${dayType}|${lineDir}`
      let hours = measured.get(id)
      if (!hours) measured.set(id, hours = new Map())
      hours.set(Number(hour), seconds)
    }
    for (const [key, seconds] of Object.entries(OBSERVED_PROFILE_INTERP_S)) {
      const [dayType, hourText, lineDir] = key.split(':') as [string, string, string]
      const hours = measured.get(`${dayType}|${lineDir}`)!
      const hour = Number(hourText)
      const near = [...hours.keys()].filter(h => Math.abs(h - hour) <= 8).map(h => hours.get(h)!)
      expect(seconds, key).toBeLessThanOrEqual(2 * Math.max(...near))
      expect(seconds, key).toBeGreaterThanOrEqual(Math.min(...near) / 2)
    }
  })

  it('says which range it was fitted on', () => {
    expect(OBSERVED_META.from <= OBSERVED_META.to).toBe(true)
    expect(OBSERVED_META.days.WD).toBeGreaterThan(0)
  })
})
