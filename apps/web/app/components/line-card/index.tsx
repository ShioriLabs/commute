import type { CompactLineTimetable, CompactSchedule } from '@commute/schemas'
import { useMemo } from 'react'
import { ArrowCircleRightIcon, CaretRightIcon, NavigationArrowIcon } from '@phosphor-icons/react'
import ExitLink from '~/components/exit-link'
import PaneLink from '~/components/pane-stack/pane-link'
import { usePaneStack } from '~/components/pane-stack/context'
import { getForegroundColor, getTintFromColor } from 'utils/colors'
import { lineStroke } from 'utils/oklch'
import { departureSortKey, getRelativeDepartureLabel, isImminentDeparture, parseMinute } from 'utils/schedules'
import { formatPlatformCode, joinLabels, shortStationName } from 'utils/labels'
import { useClock } from '~/hooks/clock'
import { firstDeparture, isServiceOver, lastDepartures, minuteOfDay, restartsToday, serviceStartMinute } from 'utils/service-day'
import { lineDirectionsAt } from '@commute/constants'
import { assignDirections } from '~/lib/timetable-directions'
import PidsChevrons from './pids-chevrons'
import { compactDirections, mergeDirections, type CompactDeparture, type UpcomingDestination, type UpcomingGroup } from './compact'
import { codeOfLineKey, useLines } from '~/hooks/use-lines'

function getNextSchedules(
  schedules: CompactSchedule[],
  limit = 3
) {
  const now = new Date()
  const cutoff = now.getTime() - 60000 /* keep just departed trains */

  const upcoming = schedules
    .map(schedule => ({
      schedule,
      sortKey: departureSortKey(parseMinute(schedule[1]), now)
    }))
    .filter(entry => entry.sortKey >= cutoff)
    .sort((a, b) => a.sortKey - b.sortKey)
    .slice(0, limit)
    .map(entry => entry.schedule)

  if (upcoming.length === 0 && schedules.length > 0) {
    return [schedules[0]]
  }

  return upcoming
}

interface Props {
  line: CompactLineTimetable
  // When set, the card header links to the line's page (/lines/{operator}/{lineCode}).
  operator?: string
  /*
   * Map-only: isolate this line on the map instead of navigating, holding it at
   * full strength while the rest of the network fades. Supplied by StationSheet;
   * the standalone station page leaves it unset and the header stays a link to
   * the line page.
   *
   * Isolating is not a lesser action than the link it replaces: it opens the
   * line sheet too, so the rider gets the detail AND sees the shape on the map.
   * Must be referentially stable, like onSelectDeparture beside it.
   */
  onIsolateLine?: (key: string) => void
  /*
   * The same line on the next service day's board, for "mulai lagi" once a
   * destination has finished. See useNextDayTimetable. Undefined while it loads
   * or where the line does not run tomorrow; the row then says when it ended.
   */
  nextDayLine?: CompactLineTimetable
  // Home glance: one row per platform direction, soonest train only.
  compact?: boolean
  // Picks station-dependent direction names (LINE_DIRECTION_SECTIONS).
  stationCode?: string
}

export default function LineCard({ line, operator, onIsolateLine, nextDayLine, compact, stationCode }: Props) {
  const stack = usePaneStack()
  // Shared 10s clock — one timer for the whole feed instead of one per card.
  const nowMs = useClock()
  const lastUpdated = useMemo(() => new Date(nowMs), [nowMs])

  /*
   * The timetable carries a line key; its name and colour come from the
   * dictionary. Falls back to the bare code and a neutral grey while
   * /operators is still in flight, so the card renders rather than blanking.
   */
  const { line: lookupLine } = useLines()
  const resolved = lookupLine(line.line)
  const lineCode = codeOfLineKey(line.line)
  const lineName = resolved?.name ?? (lineCode || 'Lin lain')
  const lineColor = resolved?.colorCode ?? '#94a3b8'

  /*
   * Where this line's service day starts, from its overnight gap. Over the whole
   * line on purpose: a peak-only short-turn has a midday gap longer than its
   * night. Null for a line that never stops, which is never "over".
   */
  const serviceStart = useMemo(
    () => serviceStartMinute(line.timetable.flatMap(group =>
      group.destinations.flatMap(destination => destination.schedules.map(schedule => schedule[1])))),
    [line.timetable]
  )

  const nextStart = useMemo(
    () => nextDayLine
      ? serviceStartMinute(nextDayLine.timetable.flatMap(group =>
          group.destinations.flatMap(destination => destination.schedules.map(schedule => schedule[1]))))
      : null,
    [nextDayLine]
  )

  const upcomingGroups = useMemo((): UpcomingGroup[] => {
    const nowMinute = minuteOfDay(lastUpdated)
    return assignDirections(line.timetable, lineDirectionsAt(line.line, stationCode))
      .map((group) => {
        const destinations = group.destinations
          .map((destination) => {
            /*
             * Past the last departure, say so, rather than let getNextSchedules
             * fall back to the first train of the day and present it as next.
             * Per destination, so a short-turn that finished at 21.00 reads as
             * done while the full run beside it is still going.
             */
            const last = serviceStart === null
              ? undefined
              : lastDepartures(destination.schedules, serviceStart, 1)[0]
            const over = last !== undefined && serviceStart !== null && isServiceOver(nowMinute, last[1], serviceStart)
            /*
             * When it starts again. Before the line's first train in the small
             * hours that is today's board; any other time it is tomorrow's,
             * matched by group and destination so a short-turn restarts with
             * its own first train rather than the full run's.
             */
            let restart: CompactSchedule | undefined
            if (over) {
              if (restartsToday(nowMinute, serviceStart)) {
                restart = firstDeparture(destination.schedules, serviceStart)
              } else if (nextDayLine) {
                const same = (d: { boundFor: string, via: string | null }) =>
                  d.boundFor === destination.boundFor && d.via === destination.via
                const match = nextDayLine.timetable.find(g => g.key === group.key)?.destinations.find(same)
                  ?? nextDayLine.timetable.flatMap(g => g.destinations).find(same)
                if (match) restart = firstDeparture(match.schedules, nextStart ?? serviceStart)
              }
            }
            return {
              boundFor: destination.boundFor,
              via: destination.via,
              schedules: over ? [last] : getNextSchedules(destination.schedules),
              over,
              restart,
              direction: destination.direction
            }
          })
          .filter(destination => destination.schedules.length > 0)

        return {
          key: group.key,
          label: group.label,
          platformCode: group.platformCode,
          destinations
        }
      })
      .filter(group => group.destinations.length > 0)
  }, [line.line, line.timetable, stationCode, lastUpdated, serviceStart, nextDayLine, nextStart])

  const compactList = useMemo(
    () => compact
      ? compactDirections(upcomingGroups, minute => departureSortKey(parseMinute(minute), lastUpdated),
          minute => (departureSortKey(parseMinute(minute), lastUpdated) - lastUpdated.getTime()) / 60000
        )
      : undefined,
    [compact, upcomingGroups, lastUpdated]
  )

  // The full board under the same curated names; destinations no name covers keep their group.
  const boardGroups = useMemo(
    () => compact
      ? []
      : mergeDirections(upcomingGroups, false).map(({ key, direction, members, platformCode, destinations }) => ({
          key,
          label: direction ? [direction.name] : members[0]!.label,
          platformCode,
          destinations
        })),
    [compact, upcomingGroups]
  )

  if (upcomingGroups.length === 0) return null

  const title = <h1 id={`line-name-${lineName}`} className="font-bold text-base">{lineName}</h1>
  const chevron = <CaretRightIcon weight="bold" className="w-4 h-4 text-slate-600" />

  /*
   * Three headers, in order of what the tap can usefully do.
   *
   * On the map the header ISOLATES rather than navigates: the rider is already
   * looking at the network, so drawing the line in place beats sending them to a
   * page about it — and beginIsolate opens the line sheet too, so no detail is
   * lost. Off the map there is nothing to isolate, so it stays a link.
   *
   * TJ has no line-detail (topology) page yet, and a card off a stale cache can
   * arrive with no line key at all; neither has anywhere to go, so both render
   * as plain text.
   */
  const actionable = operator && operator !== 'TJ' && lineCode
  /*
   * On a desktop map the header pushes the line onto the deck, so the line sits
   * beside the station it was opened from instead of replacing it. The push and
   * the isolate are one gesture: PaneLink owns the card, onIsolateLine draws the
   * line on the map underneath it.
   *
   * Where there is no deck (a phone, or the standalone station page) PaneLink
   * falls through to a normal navigation, so the isolate-only button stays the
   * behaviour there.
   */
  const heading = !actionable
    ? title
    : onIsolateLine
      ? stack?.canPush
        ? (
            <PaneLink
              pane={{ kind: 'line', operator, code: lineCode }}
              className="flex items-center justify-between gap-2"
              aria-label={`Lihat rute ${lineName}`}
              // onPushed, not onClick: the isolate belongs to the card, so it
              // must not fire on a ⌘-click opening a new tab or on a refused
              // push that falls through to a normal navigation.
              onPushed={() => onIsolateLine(`${operator}:${lineCode}`)}
            >
              {title}
              {chevron}
            </PaneLink>
          )
        : (
            <button
              type="button"
              className="flex items-center justify-between gap-2 w-full text-left"
              onClick={() => onIsolateLine(`${operator}:${lineCode}`)}
              aria-label={`Sorot ${lineName} di peta`}
            >
              {title}
              {chevron}
            </button>
          )
      : (
          <ExitLink
            to={`/lines/${operator}/${lineCode}`}
            className="flex items-center justify-between gap-2"
            aria-label={`Lihat rute ${lineName}`}
          >
            {title}
            {chevron}
          </ExitLink>
        )

  return (
    <li
      className="rounded-xl w-full min-h-8 shadow-lg border-t-16 border-gray-100"
      style={{ borderTopColor: lineStroke(lineColor), backgroundColor: getTintFromColor(lineColor, 0.065) }}
      aria-label={`Jadwal untuk jalur ${lineName}`}
    >
      <article
        className="px-4 py-2.5 border-b-2"
        style={{ borderBottomColor: getTintFromColor(lineColor, 0.3) }}
        aria-labelledby={`line-name-${lineName}`}
      >
        {heading}
      </article>
      <ul>
        {compactList?.map(direction => (
          <li
            key={direction.key}
            className="border-t first:border-t-0 px-4 py-3 flex flex-col gap-1.5"
            style={{ borderTopColor: getTintFromColor(lineColor, 0.3) }}
            aria-label={`Jadwal menuju ${direction.label}`}
          >
            {direction.multi && (
              <span className="text-xs font-bold text-slate-700 uppercase tracking-wide truncate">
                {direction.label}
              </span>
            )}
            <ul className="flex flex-col gap-1">
              {direction.departures.map(departure => (
                <CompactDepartureRow
                  key={`${destinationKey(departure)}@${departure.schedule[1]}`}
                  departure={departure}
                  direction={direction.label}
                  large={!direction.multi}
                  lineColor={lineColor}
                  now={lastUpdated}
                />
              ))}
              {direction.ended && (
                <li className="flex items-baseline justify-between gap-3" aria-label={`Layanan sudah selesai, ${endedNote(direction.ended.restart, direction.ended.last)}`}>
                  <span className="text-sm text-slate-800 truncate">{shortStationName(direction.multi ? direction.ended.boundFor ?? '' : direction.label)}</span>
                  <span className="text-sm tabular-nums text-gray-600 shrink-0">
                    <span className="font-bold text-slate-600">Udahan</span>
                    {', '}
                    {endedNote(direction.ended.restart, direction.ended.last)}
                  </span>
                </li>
              )}
            </ul>
            {direction.platformCode && <PlatformPill platformCode={direction.platformCode} lineColor={lineColor} />}
          </li>
        ))}
        {!compactList && boardGroups.map((group) => {
          // Synthetic/shimmed single-destination groups label themselves by
          // their terminus; a "menuju X" header over an "X" row is noise.
          // A platform badge still has to surface though, so keep the header
          // (minus the redundant label) whenever there is one to show.
          const labelIsRedundant = (
            group.destinations.length === 1
            && group.label.length === 1
            && group.label[0] === group.destinations[0].boundFor
          )
          const showHeader = !labelIsRedundant || Boolean(group.platformCode)

          return (
            <li
              key={group.key}
              className="border-t first:border-t-0"
              style={{ borderTopColor: getTintFromColor(lineColor, 0.3) }}
              aria-label={`Jadwal menuju ${group.label.join(', ')}`}
            >
              {showHeader && (
                <DirectionHeader label={labelIsRedundant ? undefined : group.label} platformCode={group.platformCode} lineColor={lineColor} />
              )}
              <ul>
                {group.destinations.map(destination => (
                  destination.over
                    ? <EndedRow key={destinationKey(destination)} boundFor={destination.boundFor} via={destination.via} note={endedNote(destination.restart, destination.schedules[0])} />
                    : <DepartureRow key={destinationKey(destination)} destination={destination} lineColor={lineColor} now={lastUpdated} showFollowing />
                ))}
              </ul>
            </li>
          )
        })}
      </ul>
    </li>
  )
}

const formatMinute = (minute: number) => parseMinute(minute).toLocaleTimeString('id-ID', { timeStyle: 'short' })

const destinationKey = (destination: { boundFor: string, via: string | null }) =>
  `${destination.boundFor}${destination.via ? `:${destination.via}` : ''}`

// "mulai lagi" is what a rider can act on; the last time is only the fallback
// for when tomorrow's board has not said.
function endedNote(restart: CompactSchedule | undefined, last: CompactSchedule) {
  return restart ? `mulai lagi ${formatMinute(restart[1])}` : `terakhir ${formatMinute(last[1])}`
}

function DirectionHeader({ label, platformCode, lineColor }: { label?: string[], platformCode?: string | null, lineColor: string }) {
  return (
    <div
      className="px-4 py-1.5 flex items-center gap-2"
      style={{ backgroundColor: getTintFromColor(lineColor, 0.16) }}
    >
      {label && (
        <NavigationArrowIcon weight="fill" className="w-3 h-3 rotate-90 shrink-0" style={{ color: lineStroke(lineColor) }} />
      )}
      <span className="grow min-w-0 text-xs font-bold text-slate-700 uppercase tracking-wide truncate">
        {label ? joinLabels(label) : ''}
      </span>
      {platformCode && <PlatformPill platformCode={platformCode} lineColor={lineColor} />}
    </div>
  )
}

function PlatformPill({ platformCode, lineColor }: { platformCode: string, lineColor: string }) {
  return (
    <span
      className={`self-start text-xs font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${getForegroundColor(lineColor) === 'LIGHT' ? 'text-white' : 'text-ink'}`}
      style={{ backgroundColor: lineColor }}
      aria-label={`Berangkat dari peron ${platformCode}`}
    >
      {'Peron '}
      {formatPlatformCode(platformCode)}
    </span>
  )
}

// Large rows read "Direction (Terminus)" like Transit's single-terminus rows.
function CompactDepartureRow({ departure, direction, large, lineColor, now }: {
  departure: CompactDeparture
  direction?: string
  large: boolean
  lineColor: string
  now: Date
}) {
  const time = parseMinute(departure.schedule[1])
  const relativeLabel = getRelativeDepartureLabel(now, time)
  const label = relativeLabel ?? time.toLocaleTimeString('id-ID', { timeStyle: 'short' })
  const imminent = isImminentDeparture(now, time)
  // Skip whatever the direction name already says.
  const said = (stop: string) => direction?.includes(stop) ?? false
  const name = large && direction ? direction : departure.boundFor
  const via = departure.via && !said(departure.via) ? `via ${shortStationName(departure.via)}` : ''
  const terminus = !large || said(departure.boundFor)
    ? via
    : `(${[shortStationName(departure.boundFor), via].filter(Boolean).join(' ')})`
  const spoken = `Arah ${departure.boundFor}${departure.via ? ` via ${departure.via}` : ''}, tiba pukul ${time.toLocaleTimeString('id-ID', { timeStyle: 'short' })}`

  // Readers get one sentence per row; everything visible is aria-hidden.
  return (
    <li className="flex items-center justify-between gap-3">
      <span className="sr-only">{spoken}</span>
      <span className={`flex items-start gap-1.5 min-w-0 ${large ? 'text-base' : 'text-sm'}`}>
        {/* h-lh keeps the arrow on the first line when the name wraps */}
        <span className="h-lh flex items-center shrink-0">
          <ArrowCircleRightIcon weight="fill" aria-hidden className={large ? 'w-5 h-5' : 'w-4 h-4'} style={{ color: lineStroke(lineColor) }} />
        </span>
        <span className={`min-w-0 ${large ? '' : 'truncate'}`}>
          <span className={`${large ? 'text-base' : 'text-sm'} font-semibold text-slate-800`} aria-hidden>{shortStationName(name)}</span>
          {terminus && (
            <span className="text-xs text-gray-600" aria-hidden>
              {' '}
              {terminus}
            </span>
          )}
        </span>
      </span>
      <span className="flex items-center gap-1.5 shrink-0">
        {imminent && <PidsChevrons color={lineColor} />}
        <span className={`${large ? 'text-2xl' : 'text-lg'} font-bold tabular-nums leading-tight`} aria-hidden>{label}</span>
      </span>
    </li>
  )
}

function DestinationName({ boundFor, via }: { boundFor?: string, via?: string | null }) {
  return (
    <div className="flex flex-col min-w-0">
      {boundFor && <span className="text-sm text-slate-800 truncate">{boundFor}</span>}
      { /* eslint-disable-next-line @stylistic/jsx-one-expression-per-line */ }
      {via && <span className="text-xs text-gray-600">via {via}</span>}
    </div>
  )
}

function EndedRow({ boundFor, via, note }: { boundFor?: string, via?: string | null, note: string }) {
  return (
    <li
      className="py-2.5 px-4 flex items-baseline justify-between gap-3"
      aria-label={boundFor ? `Layanan menuju ${boundFor} sudah selesai, ${note}` : `Layanan sudah selesai, ${note}`}
    >
      <DestinationName boundFor={boundFor} via={via} />
      <div className="text-right flex flex-col shrink-0">
        <span className="text-base font-bold leading-tight text-slate-600">Udahan</span>
        <span className="text-sm tabular-nums text-gray-600">{note}</span>
      </div>
    </li>
  )
}

function DepartureRow({ destination, lineColor, now, showFollowing = false }: {
  destination: UpcomingDestination
  lineColor: string
  now: Date
  showFollowing?: boolean
}) {
  const departure = parseMinute(destination.schedules[0][1])
  const relativeLabel = getRelativeDepartureLabel(now, departure)
  const absoluteTime = departure.toLocaleTimeString('id-ID', { timeStyle: 'short' })
  const imminent = isImminentDeparture(now, departure)
  const following = showFollowing ? destination.schedules.slice(1, 3).map(sched => formatMinute(sched[1])).join(', ') : ''

  return (
    <li
      className="py-2.5 px-4 flex items-baseline justify-between gap-3"
      aria-label={`Jadwal menuju ${destination.boundFor}`}
    >
      <DestinationName boundFor={destination.boundFor} via={destination.via} />
      <div className="text-right flex flex-col shrink-0">
        <span className="flex items-center justify-end gap-1.5">
          {imminent && <PidsChevrons color={lineColor} />}
          {relativeLabel
            ? (
                <span className="text-2xl font-bold tabular-nums leading-tight" aria-label={relativeLabel === 'Sekarang' ? 'Keberangkatan berikutnya dalam beberapa menit' : `Keberangkatan berikutnya dalam ${relativeLabel.replace('mnt', 'menit')}`}>
                  {relativeLabel}
                </span>
              )
            : (
                <span className="text-2xl font-bold tabular-nums leading-tight" aria-label={`Keberangkatan berikutnya pada ${absoluteTime}`}>
                  {absoluteTime}
                </span>
              )}
        </span>
        {following && (
          <span className="text-sm tabular-nums text-gray-600" aria-label={`Keberangkatan selanjutnya: ${following}`}>
            {'lalu '}
            {following}
          </span>
        )}
      </div>
    </li>
  )
}
