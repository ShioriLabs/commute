import { lineDirectionsAt, type LineDirection } from '@commute/constants'
import { joinNames, splitSponsor } from '../../utils/labels'

// Shared with functions/_middleware.ts: no `~/` or `utils/` imports here.

interface Destination {
  boundFor: string
  via: string | null
  schedules: readonly unknown[]
}

interface Group {
  label: string[]
  destinations: Destination[]
}

export interface StationDirection {
  // The curated name in full, the same for every group in the direction.
  key: string
  // The curated name, minus the places not served from here.
  name: string
  showWithinMinutes?: number
}

type Directed<G extends Group> = Omit<G, 'destinations'> & {
  destinations: (G['destinations'][number] & { direction?: StationDirection })[]
}

export interface DirectionTimetable {
  line: string
  timetable: Group[]
}

const placesIn = (name: string) => name.split(/, | & /)

function matchDirection(group: Group, { boundFor, via }: Destination, directions: LineDirection[]) {
  return directions.find(direction =>
    direction.termini.includes(boundFor)
    && (!direction.through || direction.through.some(stop => group.label.includes(stop) || via === stop))
  )
}

/**
 * Puts a curated direction on every destination. A group runs one way, so it
 * follows the direction most of its trips match: by terminus alone, Bojonggede's
 * northbound Depok short runs would file under "Bogor & Nambo". Pass the whole
 * day's schedules, names are trimmed to what `groups` serve.
 */
export function assignDirections<G extends Group>(groups: G[], directions: LineDirection[]): Directed<G>[] {
  const assigned = groups.map((group) => {
    const matches = group.destinations.map(destination => matchDirection(group, destination, directions))
    const trips = new Map<LineDirection, number>()
    matches.forEach((match, i) => {
      if (match) trips.set(match, (trips.get(match) ?? 0) + group.destinations[i].schedules.length)
    })
    const main = [...trips].sort((a, b) => b[1] - a[1])[0]?.[0]
    // Occasional services keep a row of their own.
    return matches.map(match => match?.showWithinMinutes !== undefined ? match : main)
  })

  const served = new Map<LineDirection, Set<string>>()
  assigned.forEach((matches, g) => matches.forEach((direction, d) => {
    const { boundFor, schedules } = groups[g].destinations[d]
    if (direction && schedules.length > 0) served.set(direction, (served.get(direction) ?? new Set()).add(boundFor))
  }))

  const resolved = new Map<LineDirection, StationDirection>()
  for (const [direction, termini] of served) {
    const places = placesIn(direction.name).filter(place => termini.has(place) || direction.through?.includes(place))
    resolved.set(direction, {
      key: direction.name,
      name: places.some(place => termini.has(place)) ? joinNames(places) : direction.name,
      showWithinMinutes: direction.showWithinMinutes
    })
  }

  return groups.map((group, g) => ({
    ...group,
    destinations: group.destinations.map((destination, d) => {
      const direction = assigned[g][d]
      return { ...destination, direction: direction && resolved.get(direction) }
    })
  }))
}

// Below this many trips a day, a direction doesn't get to lead the list.
const REGULAR_TRIPS = 10

/** Where trains from a station go: the main destination of each direction, then the rest. */
export function timetableDestinations(timetable: DirectionTimetable[], stationCode: string): string[] {
  const found = new Map<string, { trips: number, leads: boolean }>()

  for (const line of timetable) {
    const directions = lineDirectionsAt(line.line, stationCode.toUpperCase())
    for (const group of line.timetable) {
      const [{ destinations }] = assignDirections([group], directions)
      const trips = new Map<string, number>()
      const named = new Set<string>()
      for (const { boundFor, schedules, direction } of destinations) {
        if (schedules.length === 0) continue
        trips.set(boundFor, (trips.get(boundFor) ?? 0) + schedules.length)
        if (direction && placesIn(direction.name).includes(boundFor)) named.add(boundFor)
      }
      const byTrips = [...trips].sort((a, b) => b[1] - a[1])
      const total = byTrips.reduce((sum, [, count]) => sum + count, 0)
      const kept = named.size > 0 ? byTrips.filter(([name]) => named.has(name)) : byTrips.slice(0, 1)
      kept.forEach(([boundFor, count], i) => {
        const { name } = splitSponsor(boundFor, 0)
        const before = found.get(name)
        found.set(name, {
          trips: (before?.trips ?? 0) + count,
          leads: (before?.leads ?? false) || (i === 0 && total >= REGULAR_TRIPS)
        })
      })
    }
  }

  return [...found]
    .sort(([, a], [, b]) => Number(b.leads) - Number(a.leads) || b.trips - a.trips)
    .map(([name]) => name)
}
