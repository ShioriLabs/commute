import type { Passing } from './arrivals'
import type { Dir } from './snapshots'

// Cut a bus's passings into trips. Trips may have holes; only adjacent, seen passings make a hop time.

/** Passings farther apart than this are two trips. */
export const TRIP_BREAK_MS = 30 * 60_000

export interface Trip {
  route: string
  dir: Dir
  passings: Passing[]
}

export function splitTrips(passings: readonly Passing[], breakMs = TRIP_BREAK_MS): Trip[] {
  const trips: Trip[] = []
  let current: Trip | undefined
  for (const p of passings) {
    const last = current?.passings.at(-1)
    const continues = current && last
      && current.route === p.route
      && current.dir === p.dir
      && p.index > last.index
      && p.t - last.t <= breakMs
    if (continues) {
      current!.passings.push(p)
    } else {
      current = { route: p.route, dir: p.dir, passings: [p] }
      trips.push(current)
    }
  }
  return trips
}

export interface Hop {
  route: string
  dir: Dir
  /** Index of the stop the hop leaves. */
  from: number
  /** Passing time at `from`, ms. */
  t: number
  durationMs: number
}

/** Times between adjacent stops, departure to departure. Skip interpolated passings (span above 1). */
export function hops(trip: Trip, unhealthy?: { overlaps: (from: number, to: number) => boolean }): Hop[] {
  const out: Hop[] = []
  const list = trip.passings
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1]!, b = list[i]!
    if (b.index !== a.index + 1 || a.span !== 1 || b.span !== 1) continue
    if (unhealthy?.overlaps(a.t, b.t)) continue
    out.push({ route: trip.route, dir: trip.dir, from: a.index, t: a.t, durationMs: b.t - a.t })
  }
  return out
}
