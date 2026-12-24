import type { CompactLineGroupedTimetable, Line } from '@commute/schemas'
import { lineDirectionsAt, type LineDirection } from '@commute/constants'
import { codeOfLineKey } from '~/hooks/line-keys'
import { serviceStartMinute, servicePosition } from 'utils/service-day'

export interface DepartureRow {
  key: string
  tripNumber: string | null
  boundFor: string
  via: string | null
  minute: number
  // Epoch ms on the service day, so a 00.13 train sorts after 23.xx.
  sortKey: number
}

export interface DirectionGroup {
  key: string
  lineKey: string
  lineCode: string
  lineName: string
  lineColor: `#${string}`
  // Hand-written direction name (LINE_DIRECTIONS), else the API's last label.
  name: string
  label: string[]
  platformCode: string | null
  rows: DepartureRow[]
}

export interface HourBlock {
  hour: number
  rows: DepartureRow[]
}

// Midnight of the service day `now` belongs to (00.00–02.59 still counts as yesterday).
export function serviceDayMidnight(now: Date): Date {
  const day = new Date(now.getTime() - 3 * 3600_000)
  return new Date(day.getFullYear(), day.getMonth(), day.getDate())
}

export function buildGroups(
  timetable: CompactLineGroupedTimetable,
  serviceDay: Date,
  resolveLine: (key: string) => Line | undefined,
  stationCode?: string
): DirectionGroup[] {
  const groups: DirectionGroup[] = []
  for (const line of timetable) {
    const meta = resolveLine(line.line)
    const lineCode = codeOfLineKey(line.line)
    const directions = lineDirectionsAt(line.line, stationCode)
    // Over the whole line: a short-turn's midday gap can outlast its night.
    const start = serviceStartMinute(line.timetable.flatMap(g => g.destinations.flatMap(d => d.schedules.map(s => s[1])))) ?? 3 * 60
    const timeOf = (minute: number) => new Date(serviceDay.getFullYear(), serviceDay.getMonth(), serviceDay.getDate(), 0, start + servicePosition(minute, start)).getTime()
    for (const group of line.timetable) {
      const rows: DepartureRow[] = []
      for (const destination of group.destinations) {
        for (const [tripNumber, minute] of destination.schedules) {
          rows.push({
            key: `${destination.boundFor}:${tripNumber ?? ''}:${minute}`,
            tripNumber,
            boundFor: destination.boundFor,
            via: destination.via,
            minute,
            sortKey: timeOf(minute)
          })
        }
      }
      rows.sort((a, b) => a.sortKey - b.sortKey)
      groups.push({
        key: `${line.line}:${group.key}`,
        lineKey: line.line,
        lineCode,
        lineName: meta?.name ?? lineCode,
        lineColor: meta?.colorCode ?? '#94a3b8',
        name: directionName(rows, group.label, directions) ?? group.label[group.label.length - 1] ?? lineCode,
        label: group.label,
        platformCode: group.platformCode,
        rows
      })
    }
  }
  return disambiguate(groups)
}

// The via most of a group's departures carry, if any.
function dominantVia(rows: DepartureRow[]): string | null {
  const counts = new Map<string, number>()
  for (const row of rows) if (row.via) counts.set(row.via, (counts.get(row.via) ?? 0) + 1)
  let best: string | null = null
  for (const [via, count] of counts) if (best === null || count > counts.get(best)!) best = via
  return best
}

// Two tabs of one line under one curated name (the stick's "Kampung Bandan" both ways round the loop) get their via.
function disambiguate(groups: DirectionGroup[]): DirectionGroup[] {
  const seen = new Map<string, number>()
  for (const g of groups) seen.set(`${g.lineKey}|${g.name}`, (seen.get(`${g.lineKey}|${g.name}`) ?? 0) + 1)
  return groups.map((g) => {
    if ((seen.get(`${g.lineKey}|${g.name}`) ?? 0) < 2) return g
    const via = dominantVia(g.rows)
    return via ? { ...g, name: `${g.name} via ${via}` } : g
  })
}

// The curated direction most of the group's departures fall under (same matching as line-card mergeDirections).
export function directionName(rows: DepartureRow[], label: string[], directions: LineDirection[]): string | null {
  const counts = new Map<string, number>()
  for (const row of rows) {
    const direction = directions.find(d =>
      d.termini.includes(row.boundFor)
      && (!d.through || d.through.some(stop => label.includes(stop) || row.via === stop))
    )
    if (direction) counts.set(direction.name, (counts.get(direction.name) ?? 0) + 1)
  }
  let best: string | null = null
  for (const [name, count] of counts) {
    if (best === null || count > counts.get(best)!) best = name
  }
  return best
}

export function hourOfMinute(minute: number): number {
  return Math.floor((((minute % 1440) + 1440) % 1440) / 60)
}

// Rows must already be in service order (sortKey).
export function hourBlocks(rows: DepartureRow[]): HourBlock[] {
  const blocks: HourBlock[] = []
  for (const row of rows) {
    const hour = hourOfMinute(row.minute)
    const last = blocks[blocks.length - 1]
    if (last && last.hour === hour) last.rows.push(row)
    else blocks.push({ hour, rows: [row] })
  }
  return blocks
}

export interface DestinationMarks {
  primary: string | null
  marks: Map<string, string>
}

// The destination the heading names goes unmarked, else the most frequent; the rest get a short letter mark.
export function destinationMarks(rows: DepartureRow[], directionName = ''): DestinationMarks {
  // A " via X" suffix names a waypoint, not a destination.
  const named = new Set(directionName.split(' via ')[0].split(/, | & /))
  const counts = new Map<string, number>()
  for (const row of rows) counts.set(row.boundFor, (counts.get(row.boundFor) ?? 0) + 1)
  const ordered = [...counts.entries()].sort((a, b) => Number(named.has(b[0])) - Number(named.has(a[0])) || b[1] - a[1] || a[0].localeCompare(b[0]))
  const marks = new Map<string, string>()
  const used = new Set<string>()
  for (const [name] of ordered.slice(1)) {
    let mark = name.charAt(0).toUpperCase()
    for (let len = 2; used.has(mark) && len <= name.length; len++) {
      mark = name.charAt(0).toUpperCase() + name.slice(1, len).toLowerCase()
    }
    used.add(mark)
    marks.set(name, mark)
  }
  return { primary: ordered[0]?.[0] ?? null, marks }
}

export function formatHourMinute(minute: number): string {
  const m = ((minute % 1440) + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}.${String(m % 60).padStart(2, '0')}`
}
