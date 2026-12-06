import type { CompactSchedule } from '@commute/schemas'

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
  label: string[]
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

/*
 * Home-card view of a line, after Transit: groups sharing a platform are one
 * direction; a single terminus shows one train, several list the next few. `sortKey` maps a schedule minute
 * to a comparable time (departureSortKey in the app, so post-midnight sorts last).
 */
export function compactDirections(
  groups: UpcomingGroup[],
  sortKey: (minute: number) => number
): CompactDirection[] {
  const merged = new Map<string, UpcomingGroup[]>()
  for (const group of groups) {
    const key = group.platformCode ? `platform:${group.platformCode}` : `group:${group.key}`
    merged.set(key, [...(merged.get(key) ?? []), group])
  }

  const directions = [...merged.entries()].map(([key, members]) => {
    // A lone group keeps its full label; merged ones name each route by its first stop.
    const label = members.length === 1
      ? members[0].label
      : [...new Set(members.map(g => g.label[0]).filter(Boolean))]
    const destinations = members.flatMap(g => g.destinations)
    const running = destinations.filter(d => !d.over && d.schedules.length > 0)
    const direction: CompactDirection = { key, label, platformCode: members[0].platformCode, departures: [], multi: false }

    if (running.length > 0) {
      const next = running
        .flatMap(d => d.schedules.map(schedule => ({ boundFor: d.boundFor, via: d.via, schedule })))
        .sort((a, b) => sortKey(a.schedule[1]) - sortKey(b.schedule[1]))
        .slice(0, MULTI_LIMIT)
      // Several termini on paper, but the next few all go one way: show it as one.
      direction.multi = next.some(d => d.boundFor !== next[0].boundFor || d.via !== next[0].via)
      direction.departures = direction.multi ? next : next.slice(0, 1)
      return { direction, rank: sortKey(direction.departures[0].schedule[1]) }
    }

    const restarts = destinations.flatMap(d => d.restart ? [d.restart] : [])
    const lasts = destinations.flatMap(d => d.schedules.slice(0, 1))
    direction.ended = {
      boundFor: destinations.length === 1 ? destinations[0].boundFor : undefined,
      restart: restarts.sort((a, b) => a[1] - b[1])[0],
      last: lasts.sort((a, b) => b[1] - a[1])[0]
    }
    return { direction, rank: Number.POSITIVE_INFINITY }
  })

  return directions
    .sort((a, b) => a.rank - b.rank)
    .map(entry => entry.direction)
}
