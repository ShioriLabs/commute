import type { CompactSchedule } from '@commute/schemas'
import type { LineDirection } from '@commute/constants'
import { joinNames } from 'utils/labels'

export interface UpcomingDestination {
  boundFor: string
  via: string | null
  schedules: CompactSchedule[]
  over: boolean
  restart?: CompactSchedule
}

export interface UpcomingGroup {
  key: string
  label: string[]
  platformCode?: string | null
  destinations: UpcomingDestination[]
}

export interface CompactDirection {
  key: string
  label: string
  platformCode?: string | null
  // One running terminus: its next train only. Several: the next MULTI_LIMIT
  // trains in time order, each naming its own terminus. Empty when all are over.
  departures: CompactDeparture[]
  multi: boolean
  // Set only when nothing in the direction is running.
  ended?: { boundFor?: string, restart?: CompactSchedule, last: CompactSchedule }
}

export interface CompactDeparture {
  boundFor: string
  via: string | null
  schedule: CompactSchedule
}

export const MULTI_LIMIT = 3

export interface NamedDirection {
  key: string
  // The curated name (LINE_DIRECTIONS), when every destination in it has the same one.
  name?: string
  members: UpcomingGroup[]
  destinations: UpcomingDestination[]
  platformCode?: string | null
}

/*
 * Board groups regrouped by curated direction, matched per destination so one
 * group can split across names. Uncurated destinations merge by shared platform
 * (`byPlatform`, the home card) or stay in their own group (the full board).
 */
export function mergeDirections(groups: UpcomingGroup[], lineDirections: LineDirection[], byPlatform: boolean): NamedDirection[] {
  const nameOf = (group: UpcomingGroup, destination: UpcomingDestination) => lineDirections.find(direction =>
    direction.termini.includes(destination.boundFor)
    && (!direction.through || direction.through.some(stop => group.label.includes(stop) || destination.via === stop))
  )?.name

  const merged = new Map<string, { name?: string, members: UpcomingGroup[] }>()
  for (const group of groups) {
    for (const destination of group.destinations) {
      const name = nameOf(group, destination)
      const key = name
        ? `direction:${name}`
        : byPlatform && group.platformCode ? `platform:${group.platformCode}` : `group:${group.key}`
      const entry = merged.get(key) ?? { ...(name ? { name } : {}), members: [] }
      entry.members.push({ ...group, destinations: [destination] })
      merged.set(key, entry)
    }
  }
  return [...merged.entries()].map(([key, { name, members }]) => ({
    key,
    ...(name ? { name } : {}),
    members,
    destinations: members.flatMap(g => g.destinations),
    platformCode: sharedPlatform(members)
  }))
}

/*
 * Home-card view of a line, after Transit. Groups merge by their curated
 * direction (LINE_DIRECTIONS), else by shared platform. `sortKey` maps a
 * schedule minute to a comparable time (departureSortKey in the app).
 */
export function compactDirections(
  groups: UpcomingGroup[],
  sortKey: (minute: number) => number,
  lineDirections: LineDirection[] = [],
  minutesUntil: (minute: number) => number = () => 0
): CompactDirection[] {
  const directions = mergeDirections(groups, lineDirections, true).flatMap(({ key, name, members, destinations, platformCode }) => {
    // Uncurated lines list their termini nearest first, by the route's stop list.
    const stops = members.flatMap(g => g.label)
    const position = (stop: string) => {
      const index = stops.indexOf(stop)
      return index === -1 ? stops.length : index
    }
    const label = name ?? joinNames([...new Set(destinations.map(d => d.boundFor))]
      .sort((a, b) => position(a) - position(b)))
    const running = destinations.filter(d => !d.over && d.schedules.length > 0)
    const direction: CompactDirection = { key, label, platformCode, departures: [], multi: false }

    if (running.length > 0) {
      const next = running
        .flatMap(d => d.schedules.map(schedule => ({ boundFor: d.boundFor, via: d.via, schedule })))
        .sort((a, b) => sortKey(a.schedule[1]) - sortKey(b.schedule[1]))
        .slice(0, MULTI_LIMIT)
      // Several termini on paper, but the next few all go one way: show it as one.
      const mixed = next.some(d => d.boundFor !== next[0].boundFor || d.via !== next[0].via)
      direction.departures = mixed ? next : next.slice(0, 1)
      // A name listing several places stays a header over its (deduped) rows, and
      // so does a short-turn: "Kampung Bandan (Manggarai)" reads as reaching Kampung Bandan.
      direction.multi = mixed || /[,&]/.test(label) || !label.includes(next[0]!.boundFor)
      const limit = lineDirections.find(d => d.name === label)?.showWithinMinutes
      if (limit !== undefined && minutesUntil(direction.departures[0].schedule[1]) > limit) return []
      return [{ direction, rank: sortKey(direction.departures[0].schedule[1]) }]
    }

    const restarts = destinations.flatMap(d => d.restart ? [d.restart] : [])
    const lasts = destinations.flatMap(d => d.schedules.slice(0, 1))
    direction.multi = /[,&]/.test(label)
    direction.ended = {
      boundFor: destinations.length === 1 ? destinations[0].boundFor : undefined,
      restart: restarts.sort((a, b) => a[1] - b[1])[0],
      last: lasts.sort((a, b) => b[1] - a[1])[0]
    }
    if (lineDirections.find(d => d.name === label)?.showWithinMinutes !== undefined) return []
    return [{ direction, rank: Number.POSITIVE_INFINITY }]
  })

  return directions
    .sort((a, b) => a.rank - b.rank)
    .map(entry => entry.direction)
}

// The pill only shows when every merged group leaves from the same platform.
function sharedPlatform(members: UpcomingGroup[]) {
  const codes = new Set(members.map(g => g.platformCode ?? null))
  return codes.size === 1 ? members[0].platformCode : null
}
