import type { Gap } from './snapshots'

/**
 * Which snapshots to trust, by how many vehicles updated since the last one. `share` is the
 * default; `count` only reproduces older numbers.
 */
export type HealthGate
  = | { kind: 'count', min: number }
    | { kind: 'share', minShare: number, minScope: number }

export const DEFAULT_GATE: HealthGate = { kind: 'share', minShare: 0.5, minScope: 20 }

/** A vehicle updated this recently is in scope. */
export const SCOPE_FRESH_MS = 600_000

export function isHealthy(gate: HealthGate, fresh: number, scope: number): boolean {
  if (gate.kind === 'count') return fresh >= gate.min
  return scope >= gate.minScope && fresh / scope >= gate.minShare
}

export type Interval = [number, number]

/** Merged, sorted [from, to] intervals with binary search. */
export function intervals(gaps: Gap[]) {
  const merged: Interval[] = []
  for (const g of [...gaps].sort((a, b) => a.from - b.from)) {
    const last = merged.at(-1)
    if (last && g.from <= last[1]) last[1] = Math.max(last[1], g.to)
    else merged.push([g.from, g.to])
  }
  /** Last interval starting at or before t, or -1. */
  const floor = (t: number) => {
    let lo = 0, hi = merged.length - 1, found = -1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (merged[mid]![0] <= t) {
        found = mid
        lo = mid + 1
      } else {
        hi = mid - 1
      }
    }
    return found
  }
  return {
    merged,
    contains: (t: number) => {
      const i = floor(t)
      return i >= 0 && t <= merged[i]![1]
    },
    overlaps: (from: number, to: number) => {
      const i = floor(to)
      return i >= 0 && merged[i]![1] > from && merged[i]![0] < to
    }
  }
}

const HOUR_MS = 3_600_000
const WIB_OFFSET_MS = 7 * HOUR_MS

export const wibHour = (t: number) => (new Date(t).getUTCHours() + 7) % 24

/** Healthy seconds per WIB hour inside [t0, t1]. */
export function healthySecondsByHour(t0: number, t1: number, unhealthy: readonly Interval[]): number[] {
  const out = new Array<number>(24).fill(0)
  if (!(t1 > t0)) return out
  const addSpan = (from: number, to: number) => {
    let t = from
    while (t < to) {
      const hourEnd = (Math.floor((t + WIB_OFFSET_MS) / HOUR_MS) + 1) * HOUR_MS - WIB_OFFSET_MS
      const next = Math.min(to, hourEnd)
      out[wibHour(t)]! += (next - t) / 1000
      t = next
    }
  }
  let cursor = t0
  for (const [from, to] of unhealthy) {
    if (to <= cursor) continue
    if (from >= t1) break
    if (from > cursor) addSpan(cursor, from)
    cursor = Math.max(cursor, Math.min(to, t1))
  }
  if (cursor < t1) addSpan(cursor, t1)
  return out
}
