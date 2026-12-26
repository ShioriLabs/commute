import type { CompactSchedule } from '@commute/schemas'
import type { StationDirection } from '~/lib/timetable-directions'
import { joinNames } from 'utils/labels'

export interface UpcomingDestination {
  boundFor: string
  via: string | null
  schedules: CompactSchedule[]
  over: boolean
  restart?: CompactSchedule
  direction?: StationDirection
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
  /** One terminus: its next train. Several: the next MULTI_LIMIT trains, each named. Empty when over. */
  departures: CompactDeparture[]
  multi: boolean
  /** Only when nothing runs that way any more. */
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
  /** When the destinations share a direction from LINE_DIRECTIONS. */
  direction?: StationDirection
  members: UpcomingGroup[]
  destinations: UpcomingDestination[]
  platformCode?: string | null
}

/** Group by direction. Others merge by platform on home, or stay apart on the board. */
export function mergeDirections(groups: UpcomingGroup[], byPlatform: boolean): NamedDirection[] {
  const merged = new Map<string, { direction?: StationDirection, members: UpcomingGroup[] }>()
  for (const group of groups) {
    for (const destination of group.destinations) {
      const { direction } = destination
      const key = direction
        ? `direction:${direction.key}`
        : byPlatform && group.platformCode ? `platform:${group.platformCode}` : `group:${group.key}`
      const entry = merged.get(key) ?? { direction, members: [] }
      entry.members.push({ ...group, destinations: [destination] })
      merged.set(key, entry)
    }
  }
  return [...merged.entries()].map(([key, { direction, members }]) => ({
    key,
    direction,
    members,
    destinations: members.flatMap(g => g.destinations),
    platformCode: sharedPlatform(members)
  }))
}

/** A line for a home card, merged by direction or platform. `sortKey` orders the times. */
export function compactDirections(
  groups: UpcomingGroup[],
  sortKey: (minute: number) => number,
  minutesUntil: (minute: number) => number = () => 0
): CompactDirection[] {
  const directions = mergeDirections(groups, true).flatMap(({ key, direction: curated, members, destinations, platformCode }) => {
    /** Nearest terminus first, by the route. */
    const stops = members.flatMap(g => g.label)
    const position = (stop: string) => {
      const index = stops.indexOf(stop)
      return index === -1 ? stops.length : index
    }
    const label = curated?.name ?? joinNames([...new Set(destinations.map(d => d.boundFor))]
      .sort((a, b) => position(a) - position(b)))
    const running = destinations.filter(d => !d.over && d.schedules.length > 0)
    const direction: CompactDirection = { key, label, platformCode, departures: [], multi: false }

    if (running.length > 0) {
      const next = running
        .flatMap(d => d.schedules.map(schedule => ({ boundFor: d.boundFor, via: d.via, schedule })))
        .sort((a, b) => sortKey(a.schedule[1]) - sortKey(b.schedule[1]))
        .slice(0, MULTI_LIMIT)
      /** When the next few go one way, show one. */
      const mixed = next.some(d => d.boundFor !== next[0].boundFor || d.via !== next[0].via)
      direction.departures = mixed ? next : next.slice(0, 1)
      // Several places, or a short-turn, stay a header over rows.
      direction.multi = mixed || /[,&]/.test(label) || !label.includes(next[0]!.boundFor)
      const limit = curated?.showWithinMinutes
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
    if (curated?.showWithinMinutes !== undefined) return []
    return [{ direction, rank: Number.POSITIVE_INFINITY }]
  })

  return directions
    .sort((a, b) => a.rank - b.rank)
    .map(entry => entry.direction)
}

/** Only when every group leaves from one platform. */
function sharedPlatform(members: UpcomingGroup[]) {
  const codes = new Set(members.map(g => g.platformCode ?? null))
  return codes.size === 1 ? members[0].platformCode : null
}
