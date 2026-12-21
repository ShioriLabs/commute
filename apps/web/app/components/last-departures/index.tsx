import type { CompactLineGroupedTimetable } from '@commute/schemas'
import { useMemo } from 'react'
import { getForegroundColor, getTintFromColor } from 'utils/colors'
import { shortStationName } from 'utils/labels'
import { parseMinute } from 'utils/schedules'
import { lastDepartures, servicePosition, serviceStartMinute } from 'utils/service-day'
import LineRoundel from '~/components/line-roundel'
import { codeOfLineKey, operatorOfLineKey, useLines } from '~/hooks/use-lines'

const formatMinute = (minute: number) =>
  parseMinute(minute).toLocaleTimeString('id-ID', { timeStyle: 'short' })

/*
 * The last few departures to each destination, in service-day order.
 *
 * Answers the late-night question the upcoming board cannot: at 23.40 "next
 * in 6 mnt" does not say whether that is the train home or the one after it
 * is. Per destination rather than per direction, so a short-turn gets its own
 * row: the last train TOWARD Bogor can stop at Depok, and a rider needs to see
 * that before boarding it.
 *
 * A line that never stops (no overnight gap in its timetable) has no last
 * train and is left out, rather than showing whichever departures sort last by
 * the clock.
 */
export default function LastDepartures({ timetable }: { timetable: CompactLineGroupedTimetable }) {
  const { line: lookupLine } = useLines()

  const lines = useMemo(() => timetable.flatMap((line) => {
    const start = serviceStartMinute(line.timetable.flatMap(group =>
      group.destinations.flatMap(destination => destination.schedules.map(schedule => schedule[1]))))
    if (start === null) return []
    const destinations = line.timetable.flatMap(group => group.destinations.map(destination => ({
      key: `${group.key}:${destination.boundFor}:${destination.via ?? ''}`,
      boundFor: destination.boundFor,
      via: destination.via,
      times: lastDepartures(destination.schedules, start).map(schedule => schedule[1])
    }))).filter(destination => destination.times.length > 0)
      // Earliest last train first: the one about to be missed leads.
      .sort((a, b) => servicePosition(a.times[a.times.length - 1]!, start) - servicePosition(b.times[b.times.length - 1]!, start))
    return destinations.length > 0 ? [{ line: line.line, destinations }] : []
  }), [timetable])

  if (lines.length === 0) return null

  return (
    <section className="mt-8">
      <h2 className="font-semibold text-lg px-4">Kereta terakhir</h2>
      <ul className="flex flex-col gap-3 mt-4">
        {lines.map(({ line, destinations }) => {
          const resolved = lookupLine(line)
          const lineColor = resolved?.colorCode ?? '#94a3b8'
          const chipInk = getForegroundColor(lineColor) === 'LIGHT' ? '#fff' : '#0f172a'
          return (
            <li
              key={line}
              className="rounded-xl overflow-hidden shadow-lg"
              style={{ backgroundColor: getTintFromColor(lineColor, 0.065) }}
              aria-label={`Keberangkatan terakhir ${resolved?.name ?? line}`}
            >
              <div
                className="px-4 py-1.5 flex items-center gap-2 border-b"
                style={{ borderBottomColor: getTintFromColor(lineColor, 0.3) }}
              >
                <LineRoundel size="SM" code={codeOfLineKey(line)} color={lineColor as `#${string}`} operator={operatorOfLineKey(line)} />
                <span className="font-bold text-sm">{resolved?.name ?? line}</span>
              </div>
              <ul className="py-1">
                {destinations.map((destination) => {
                  const last = destination.times[destination.times.length - 1]!
                  return (
                    <li key={destination.key} className="px-4 py-1.5 flex items-center gap-2">
                      <span className="flex-1 min-w-0 truncate text-sm text-slate-800">
                        <span className="sr-only">{destination.via ? `${destination.boundFor} via ${destination.via}` : destination.boundFor}</span>
                        <span aria-hidden>
                          {shortStationName(destination.boundFor)}
                          {destination.via && <span className="text-xs text-slate-600">{` via ${shortStationName(destination.via)}`}</span>}
                        </span>
                      </span>
                      {destination.times.slice(0, -1).map(minute => (
                        <span key={minute} className="text-xs text-slate-600 tabular-nums">{formatMinute(minute)}</span>
                      ))}
                      <span
                        className="rounded-md px-1.5 py-0.5 text-sm font-bold tabular-nums"
                        style={{ backgroundColor: lineColor, color: chipInk }}
                        aria-label={`Terakhir ${formatMinute(last)}`}
                      >
                        {formatMinute(last)}
                      </span>
                    </li>
                  )
                })}
              </ul>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
