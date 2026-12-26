import type { HeadwayRow } from '@commute/schemas'
import { ArrowCircleRightIcon, ClockIcon } from '@phosphor-icons/react'
import LineRoundel from '~/components/line-roundel'
import { getForegroundColor, getTintFromColor } from 'utils/colors'
import { lineStroke } from 'utils/oklch'
import { codeOfLineKey, operatorOfLineKey, useLines } from '~/hooks/use-lines'

// How often each corridor passes this halte, one tinted row each. A frequency, never an arrival;
// the copy must say so.

/** "tiap" and "~" mark it as an average frequency, not a countdown. */
export function formatHeadway(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60))
  return `tiap ~${minutes} mnt`
}

/** The corridor's hours, never a "last bus". Absent means unknown. */
export function serviceHoursLabel(hours: HeadwayRow['serviceHours']): string | null {
  if (!hours) return null
  if ('allDay' in hours) return '24 jam'
  const dotted = (hhmm: string) => hhmm.replace(':', '.')
  return `${dotted(hours.start)}–${dotted(hours.end)}`
}

/** Label exceptions only. Sunday-only is not "akhir pekan". */
export function dayLabel(days: HeadwayRow['days']): string | null {
  if (!days || days.length === 3) return null
  const set = new Set(days)
  const weekend = set.has('SAT') && set.has('SUN')
  if (set.has('WD')) return weekend ? null : 'hari kerja'
  if (weekend) return 'akhir pekan'
  if (set.has('SAT')) return 'Sabtu'
  if (set.has('SUN')) return 'Minggu'
  return null
}

function Frequency({ row, lineColor }: { row: HeadwayRow, lineColor: string }) {
  if (row.headwayS === null) {
    const label = dayLabel(row.days)
    return (
      <span className="ml-auto shrink-0 text-xs font-semibold text-slate-600 whitespace-nowrap">
        {label ? `${label.charAt(0).toUpperCase()}${label.slice(1)} saja` : 'Tidak beroperasi'}
      </span>
    )
  }
  const qualifier = dayLabel(row.days)
  return (
    <span className="ml-auto shrink-0 flex flex-col items-end">
      <span
        className="rounded-md px-1.5 py-0.5 text-sm font-bold tabular-nums whitespace-nowrap"
        style={{ backgroundColor: lineColor, color: getForegroundColor(lineColor) === 'LIGHT' ? '#fff' : '#0f172a' }}
      >
        {formatHeadway(row.headwayS)}
      </span>
      {qualifier && <span className="text-[11px] text-slate-600 whitespace-nowrap">{qualifier}</span>}
    </span>
  )
}

/** A corridor, with a row per labelled direction. A one-way stop gets its label too. */
function CorridorRows({ rows }: { rows: readonly HeadwayRow[] }) {
  const { line: lookupLine } = useLines()
  const first = rows[0]!
  const resolved = lookupLine(first.line)
  const lineCode = codeOfLineKey(first.line)
  const operator = operatorOfLineKey(first.line)
  const lineName = operator === 'TJ' && lineCode ? `Koridor ${lineCode}` : resolved?.name ?? (lineCode || 'Lin lain')
  const lineColor = resolved?.colorCode ?? '#94a3b8'
  const hours = serviceHoursLabel(first.serviceHours)
  const directed = rows.length > 1 || !!first.boundFor

  return (
    <li className="border-b-2 border-paper last:border-b-0 px-4 py-2" style={{ backgroundColor: getTintFromColor(lineColor, 0.1) }}>
      <div className="flex items-center gap-2 min-h-7">
        <LineRoundel code={lineCode} color={lineColor as `#${string}`} operator={operator} size="SM" />
        <span className="font-bold text-sm min-w-0 truncate">{lineName}</span>
        {hours && (
          <span className="shrink-0 flex items-center gap-1 text-xs text-slate-600 tabular-nums">
            <ClockIcon weight="bold" aria-hidden className="w-3.5 h-3.5" />
            <span className="sr-only">operasional</span>
            {hours}
          </span>
        )}
        {!directed && <Frequency row={first} lineColor={lineColor} />}
      </div>
      {directed && rows.map(row => (
        <div key={row.boundFor ?? row.line} className="flex items-center gap-3 pl-8 pt-1">
          <span className="flex items-center gap-1.5 min-w-0 text-sm text-slate-700">
            <ArrowCircleRightIcon weight="fill" aria-hidden className="w-4 h-4 shrink-0" style={{ color: lineStroke(lineColor) }} />
            <span className="sr-only">arah</span>
            <span className="truncate">{row.boundFor ?? 'semua arah'}</span>
          </span>
          <Frequency row={row} lineColor={lineColor} />
        </div>
      ))}
    </li>
  )
}

function CorridorBox({ groups }: { groups: readonly HeadwayRow[][] }) {
  return (
    <ul className="rounded-xl overflow-hidden shadow-lg">
      {groups.map(group => <CorridorRows key={group[0]!.line} rows={group} />)}
    </ul>
  )
}

interface Props {
  rows: readonly HeadwayRow[]
  /** Two boxes, once there are enough corridors. */
  split?: boolean
}

/** Fewest corridors for two boxes. */
const SPLIT_FROM = 4

/** Cut in order, where both sides have about the same rows. */
function columnsOf(groups: HeadwayRow[][]): HeadwayRow[][][] {
  if (groups.length < SPLIT_FROM) return [groups]
  /** One row each, plus one per direction. */
  const heights = groups.map(group => (group.length > 1 || group[0]!.boundFor ? 1 + group.length : 1))
  const total = heights.reduce((sum, height) => sum + height, 0)
  let cut = 1
  let left = 0
  let closest = Infinity
  heights.slice(0, -1).forEach((height, index) => {
    left += height
    const gap = Math.abs(total - 2 * left)
    if (gap < closest) {
      closest = gap
      cut = index + 1
    }
  })
  return [groups.slice(0, cut), groups.slice(cut)]
}

export default function FrequencyList({ rows, split }: Props) {
  if (rows.length === 0) return null

  // A corridor's rows come together.
  const byLine: HeadwayRow[][] = []
  for (const row of rows) {
    const last = byLine[byLine.length - 1]
    if (last && last[0]!.line === row.line) last.push(row)
    else byLine.push([row])
  }

  return (
    <section aria-label="Frekuensi kendaraan di halte ini">
      {split
        ? (
            <div className="grid grid-cols-2 gap-4 items-start">
              {columnsOf(byLine).map(column => <CorridorBox key={column[0]![0]!.line} groups={column} />)}
            </div>
          )
        : <CorridorBox groups={byLine} />}
      <p className="mt-3 px-1 text-sm text-gray-600">
        Hanya perkiraan. Harap cek layar halte atau tanyakan pramusapa
      </p>
    </section>
  )
}
