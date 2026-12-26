import { DAY_S } from '@commute/tsundere'

// Find the terminus arrival a departure board never lists.

/** A longer final hop isn't one hop. */
export const MAX_TERMINUS_HOP_S = 30 * 60

const normalise = (name: string) => name.trim().toLowerCase().replace(/^stasiun\s+/, '').replace(/-/g, ' ')

/**
 * The station `boundFor` names, or null. Ignore case, "Stasiun " and hyphens, and allow a sponsor
 * suffix. Prefer exact, then the longest match.
 */
export function signedStation(boundFor: string, stations: readonly { id: string, name: string }[]): string | null {
  const sign = normalise(boundFor)
  let best: { id: string, length: number } | null = null
  for (const station of stations) {
    const name = normalise(station.name)
    if (sign === name) return station.id
    if (sign.startsWith(`${name} `) && (best === null || name.length > best.length)) best = { id: station.id, length: name.length }
  }
  return best?.id ?? null
}

/** KCI's terminus arrival on the trip's clock, lifted past midnight. Null when it is too far for one hop. */
export function feedTerminusArrivalS(lastDepartureS: number, estimatedArrival: string): number | null {
  const [h, m, s] = estimatedArrival.split(':').map(Number)
  let arrivalS = (h ?? 0) * 3600 + (m ?? 0) * 60 + (s ?? 0)
  while (arrivalS < lastDepartureS) arrivalS += DAY_S
  return arrivalS - lastDepartureS <= MAX_TERMINUS_HOP_S ? arrivalS : null
}

/** Median run time per directed hop. Price a final hop from the same track the other way. */
export function hopRunTimesS(
  trips: readonly { lineCode: string, stops: readonly { stationId: string, departureS: number }[] }[]
): Map<string, number> {
  const samples = new Map<string, number[]>()
  for (const trip of trips) {
    for (let i = 1; i < trip.stops.length; i++) {
      const key = `${trip.lineCode}|${trip.stops[i - 1]!.stationId}|${trip.stops[i]!.stationId}`
      const gap = trip.stops[i]!.departureS - trip.stops[i - 1]!.departureS
      const bucket = samples.get(key)
      if (bucket) bucket.push(gap)
      else samples.set(key, [gap])
    }
  }
  const medians = new Map<string, number>()
  for (const [key, gaps] of samples) {
    const sorted = [...gaps].sort((a, b) => a - b)
    medians.set(key, sorted[Math.floor(sorted.length / 2)]!)
  }
  return medians
}
