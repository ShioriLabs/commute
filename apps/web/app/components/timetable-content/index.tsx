import { memo, useMemo, useState } from 'react'
import useSWR from 'swr'
import clsx from 'clsx'
import { ArrowCircleRightIcon, CaretDownIcon, CaretUpIcon, WarningIcon } from '@phosphor-icons/react'
import type { StandardResponse } from '@schema/response'
import type { CompactLineGroupedTimetable } from '@commute/schemas'
import ReportIssueLink from '~/components/report-issue-link'
import EmptyState from '~/components/empty-state'
import LineRoundel from '~/components/line-roundel'
import { fetcher } from 'utils/fetcher'
import { useNetworkStatus } from '~/hooks/network'
import { useLines } from '~/hooks/use-lines'
import { useClock } from '~/hooks/clock'
import { isImmediateDeparture } from 'utils/schedules'
import { serviceDayOf } from 'utils/service-day'
import { formatPlatformCode } from 'utils/labels'
import { getForegroundColor } from 'utils/colors'
import { lineStroke } from 'utils/oklch'
import { deprioritizeLines } from '~/utils/lines'
import { buildGroups, destinationMarks, formatHourMinute, hourBlocks, serviceDayMidnight } from './grid'

const swrConfig = {
  dedupingInterval: import.meta.env.DEV ? 0 : 60 * 60 * 1000,
  focusThrottleInterval: import.meta.env.DEV ? 0 : 60 * 60 * 1000,
  revalidateOnFocus: true,
  shouldRetryOnError: false
}

interface Props {
  operator: string
  code: string
}

const TimetableContent = memo(function TimetableContent({ operator, code }: Props) {
  const { line: resolveLine } = useLines()
  const nowMs = useClock()
  const now = useMemo(() => new Date(nowMs), [nowMs])
  // Same URL as the station board, so the two share a cache entry.
  const day = serviceDayOf(now, operator)
  const timetableUrl = useMemo(() =>
    new URL(`/stations/${operator}/${code}/timetable/grouped?compact=1&day=${day}`, import.meta.env.VITE_API_BASE_URL).href,
  [operator, code, day]
  )

  const timetable = useSWR<StandardResponse<CompactLineGroupedTimetable>>(timetableUrl, fetcher, swrConfig)
  const timetableData = timetable.data?.data
  const networkStatus = useNetworkStatus()

  // Rebuilt once per service day, not every 10s tick.
  const serviceDayKey = serviceDayMidnight(now).getTime()
  const groups = useMemo(() => {
    if (!timetableData) return []
    return deprioritizeLines(buildGroups(timetableData, new Date(serviceDayKey), resolveLine, code), g => g.lineKey, operator, code)
  }, [timetableData, serviceDayKey, resolveLine, operator, code])

  const [activeKey, setActiveKey] = useState<string | null>(null)
  const [showPast, setShowPast] = useState(false)
  const group = groups.find(g => g.key === activeKey) ?? groups[0]

  if (timetable.isLoading) {
    return (
      <div className="px-4 pb-8 mt-2 flex flex-col gap-2 max-w-3xl mx-auto">
        <div className="animate-pulse w-full h-72 bg-slate-200 rounded-lg" />
      </div>
    )
  }

  if (!timetableData?.length || !group) {
    if (networkStatus === 'OFFLINE') return <EmptyState mode="OFFLINE" onRetry={() => timetable.mutate()} />
    if (timetable.error) return <EmptyState mode="ERROR" onRetry={() => timetable.mutate()} />
    return <EmptyState mode="NO_DATA" />
  }

  const cutoff = nowMs - 60000
  const nowHour = now.getHours()
  const blocks = hourBlocks(group.rows)
  const next = group.rows.find(r => r.sortKey >= cutoff)
  // Fold leading hours that are fully gone, unless service is over for the day.
  let pastHours = 0
  if (next) {
    while (pastHours < blocks.length) {
      const b = blocks[pastHours]
      if (b.hour === nowHour || b.rows[b.rows.length - 1].sortKey >= cutoff) break
      pastHours++
    }
  }
  const shownBlocks = showPast ? blocks : blocks.slice(pastHours)
  const { primary, marks } = destinationMarks(group.rows, group.name)
  const nextInk = getForegroundColor(group.lineColor) === 'LIGHT' ? 'text-white' : 'text-ink'
  const panelId = `timetable-panel-${group.key}`

  return (
    <div className="flex flex-col max-w-3xl mx-auto pb-8">
      {networkStatus === 'OFFLINE' && (
        <div className="mx-4 mt-2 text-amber-950 bg-amber-100 flex flex-row gap-2 rounded-xl p-4 font-semibold">
          <WarningIcon weight="duotone" className="w-6 h-6" />
          Kamu sedang offline, data mungkin tidak up-to-date
        </div>
      )}

      {/* 6rem clears the standalone page's sticky header; the pushed pane sets the var to 0. */}
      {/* --jump-bar-bg: the desktop map card clears it over its wash, like the station jump bar */}
      <div className="sticky top-[var(--timetable-sticky-top,6rem)] z-[9] bg-(--jump-bar-bg,color-mix(in_srgb,var(--color-ground)_90%,transparent)) backdrop-blur-[var(--jump-bar-blur,var(--blur-sm))] border-b border-slate-100">
        <div role="tablist" aria-label="Pilih arah" className="flex gap-2 overflow-x-auto px-4 py-2 no-scrollbar">
          {groups.map((g) => {
            const isActive = g.key === group.key
            return (
              <button
                key={g.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-controls={isActive ? panelId : undefined}
                aria-label={`${g.lineName} arah ${g.name}`}
                onClick={() => {
                  setActiveKey(g.key)
                  setShowPast(false)
                }}
                className={clsx(
                  'flex items-center gap-2 pl-1 pr-3 py-1 rounded-full text-sm font-semibold whitespace-nowrap cursor-pointer transition-colors duration-200 ease-ios-spring',
                  isActive ? 'text-slate-900' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                )}
                style={isActive ? { backgroundColor: `${g.lineColor}26`, boxShadow: `inset 0 0 0 1.5px ${lineStroke(g.lineColor)}` } : undefined}
              >
                <LineRoundel code={g.lineCode} color={g.lineColor} operator={operator} size="SM" />
                {g.name}
              </button>
            )
          })}
        </div>
      </div>

      <div role="tabpanel" id={panelId}>
        <div className="px-4 pt-3 pb-2 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-600">{group.lineName}</p>
            <h2 className="flex items-start gap-1.5 text-base font-bold text-slate-900">
              <span className="sr-only">Arah</span>
              {/* h-lh keeps the arrow on the first line when the name wraps */}
              <span className="h-lh flex items-center shrink-0">
                <ArrowCircleRightIcon weight="fill" aria-hidden className="w-5 h-5" style={{ color: lineStroke(group.lineColor) }} />
              </span>
              <span className="min-w-0">{group.name}</span>
            </h2>
          </div>
          {group.platformCode && (
            <span
              className="text-xs font-bold px-2 py-0.5 rounded-full whitespace-nowrap text-slate-900 tabular-nums"
              style={{ backgroundColor: `${group.lineColor}26` }}
              aria-label={`Berangkat dari peron ${group.platformCode}`}
            >
              {'Peron '}
              {formatPlatformCode(group.platformCode)}
            </span>
          )}
        </div>

        {marks.size > 0 && (
          <p className="px-4 pb-2 text-xs text-slate-600 flex flex-wrap gap-x-3 gap-y-1">
            <span>
              {'Tanpa tanda: '}
              <b className="text-slate-700">{primary}</b>
            </span>
            {[...marks].map(([name, mark]) => (
              <span key={name}>
                <b style={{ color: lineStroke(group.lineColor) }}>{mark}</b>
                {' '}
                {name}
              </span>
            ))}
          </p>
        )}

        {pastHours > 0 && (
          <button
            type="button"
            onClick={() => setShowPast(v => !v)}
            aria-expanded={showPast}
            className="w-full flex items-center justify-center gap-1.5 py-2 text-sm font-semibold text-slate-600 cursor-pointer border-t border-slate-100"
          >
            {showPast ? <CaretUpIcon weight="bold" className="w-3 h-3" /> : <CaretDownIcon weight="bold" className="w-3 h-3" />}
            {showPast ? 'Sembunyikan jam sebelumnya' : 'Tampilkan jam sebelumnya'}
          </button>
        )}

        <ol className="border-t border-slate-100">
          {shownBlocks.map((block) => {
            const isNowHour = block.hour === nowHour
            const hourText = String(block.hour).padStart(2, '0')
            return (
              <li
                key={`${block.hour}:${block.rows[0].key}`}
                aria-label={`Jam ${hourText}`}
                className={clsx('flex border-b border-edge/5', isNowHour && 'bg-edge/3')}
              >
                <span className="w-12 shrink-0 pt-2 text-center text-lg font-bold tabular-nums text-slate-900" aria-hidden>
                  {hourText}
                </span>
                <ul className="flex flex-wrap gap-x-3 gap-y-1.5 py-2 pr-3">
                  {block.rows.map((row) => {
                    const isPast = row.sortKey < cutoff
                    const isNext = row.key === next?.key
                    const isImminent = isNext && isImmediateDeparture(now, new Date(row.sortKey))
                    const mark = marks.get(row.boundFor)
                    const label = `${formatHourMinute(row.minute)} ke ${row.boundFor}`
                    return (
                      <li
                        key={row.key}
                        aria-label={isNext ? `Keberangkatan berikutnya: ${label}` : label}
                        className={clsx(
                          'min-w-7 text-center text-base leading-6 font-semibold tabular-nums rounded-md',
                          isPast ? 'text-slate-600' : 'text-slate-900',
                          isNext && clsx('px-1.5 font-bold', nextInk),
                          isImminent && 'animate-pulse'
                        )}
                        style={isNext ? { backgroundColor: group.lineColor } : undefined}
                      >
                        {String(row.minute % 60).padStart(2, '0')}
                        {mark && (
                          <sup
                            className={clsx('ml-px text-[12px] font-bold', isPast && 'text-slate-600')}
                            style={!isNext && !isPast ? { color: lineStroke(group.lineColor) } : undefined}
                          >
                            {mark}
                          </sup>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </li>
            )
          })}
        </ol>
      </div>
      <ReportIssueLink page={`/stations/${operator}/${code}/timetable`} className="mt-6 mx-4" />
    </div>
  )
})

export default TimetableContent
