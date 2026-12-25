import { OPERATORS } from '@commute/constants'
import { memo, useMemo } from 'react'
import { CaretRightIcon } from '@phosphor-icons/react'
import clsx from 'clsx'
import useSWR from 'swr'
import type { StandardResponse } from '@schema/response'
import type { Hub } from '@commute/schemas'
import { fetcher } from 'utils/fetcher'
import ReportIssueLink from '~/components/report-issue-link'
import LineRoundel from '~/components/line-roundel'
import StationContent from '~/components/station-content'
import { sortLineKeysForDisplay } from '~/utils/lines'
import { useLines } from '~/hooks/use-lines'
import PaneLink from '~/components/pane-stack/pane-link'
import { memberVehicleIcon, type HubSelection } from './hub-switcher'
import { roundelList } from '~/components/station-roundels'
import { groupByOperator } from '~/utils/hub-members'
import { splitSponsor } from 'utils/labels'

const swrConfig = {
  dedupingInterval: import.meta.env.DEV ? 0 : 60 * 60 * 1000,
  focusThrottleInterval: import.meta.env.DEV ? 0 : 60 * 60 * 1000,
  revalidateOnFocus: true,
  shouldRetryOnError: false
}

/*
 * One fetch shared by a hub's header and body: the tile switcher in the header
 * and the member content below it must agree on the same member list.
 */
export function useHub(slug: string | null): { hub: Hub | null, isLoading: boolean } {
  const hubUrl = useMemo(() => (slug
    ? new URL(`/hubs/${slug}`, import.meta.env.VITE_API_BASE_URL).href
    : null),
  [slug]
  )
  const response = useSWR<StandardResponse<Hub>>(hubUrl, fetcher, swrConfig)
  return { hub: response.data?.data ?? null, isLoading: response.isLoading }
}

/*
 * A place hub's body: the selected member's own station content. Keyed by
 * member so switching side or operator starts that station fresh instead of
 * carrying the previous one's expanded cards along.
 */
export function HubPlaceContent({ selection, onSelectDeparture, onIsolateLine, dockedActions }: {
  selection: HubSelection
  onSelectDeparture?: (end: 'from' | 'to') => void
  onIsolateLine?: (key: string) => void
  // See StationContent: the map sheet docks the actions itself.
  dockedActions?: boolean
}) {
  const { member } = selection
  return (
    <StationContent
      key={member.id}
      operator={member.operator}
      code={member.code}
      onSelectDeparture={onSelectDeparture}
      onIsolateLine={onIsolateLine}
      dockedActions={dockedActions}
    />
  )
}

// A `hub`-kind complex (Dukuh Atas, CSW) as its member stations grouped by
// operator, each linking to that station's own page. Members are ordered by the
// API (hubStations.position).
//
// `onSelect`: the desktop page, whose rows pick the station shown beside the list instead.
const HubContent = memo(function HubContent({ hub, selectedId, onSelect }: { hub: Hub, selectedId?: string, onSelect?: (id: string) => void }) {
  const { lines: resolveLines } = useLines()

  return (
    <div className={clsx('flex flex-col gap-4', !onSelect && 'max-w-3xl mx-auto px-4')}>
      {groupByOperator(hub.members).map((group) => {
        const Vehicle = memberVehicleIcon(group.members[0]!)
        return (
          <section key={group.operator} className="flex flex-col gap-1.5">
            <h2 className="px-4 flex items-center gap-1.5 text-xs font-bold text-slate-600 uppercase tracking-wide">
              <Vehicle weight="fill" className="w-4 h-4" />
              {OPERATORS[group.operator as keyof typeof OPERATORS]?.name ?? group.operator}
            </h2>
            <ul className="rounded-2xl bg-stone-100 divide-y divide-gap overflow-hidden">
              {group.members.map((member) => {
                const { name, sponsor } = splitSponsor(member.name)
                const lines = resolveLines(sortLineKeysForDisplay(member.lines, member.operator))
                const { list, item } = roundelList(lines.length, 'SM')
                const row = (
                  <>
                    <span className="flex-1 min-w-0 flex flex-col">
                      <span className="font-bold text-base leading-5 truncate">{name}</span>
                      {sponsor && <span className="text-xs font-semibold text-slate-600 truncate">{sponsor}</span>}
                    </span>
                    {lines.length > 0 && (
                      <ul className={list}>
                        {lines.map((line, index) => (
                          <li key={line.lineCode} {...item(index)}>
                            <LineRoundel size="SM" code={line.lineCode} color={line.colorCode} operator={member.operator} />
                            <span className="sr-only">{line.name}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <CaretRightIcon weight="bold" className="w-4 h-4 text-slate-500 shrink-0" />
                  </>
                )
                const selected = member.id === selectedId
                return (
                  <li key={member.id}>
                    {onSelect
                      ? (
                          <button
                            type="button"
                            aria-current={selected || undefined}
                            onClick={() => onSelect(member.id)}
                            className={clsx('w-full text-left cursor-pointer px-4 py-3 flex items-center gap-3 transition-colors duration-200', selected && 'bg-rose-100 text-rose-800')}
                          >
                            {row}
                          </button>
                        )
                      : (
                          <PaneLink
                            pane={{ kind: 'station', operator: member.operator, code: member.code }}
                            className="px-4 py-3 flex items-center gap-3"
                          >
                            {row}
                          </PaneLink>
                        )}
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
      <ReportIssueLink page={`/hubs/${hub.slug}${selectedId ? `?m=${selectedId}` : ''}`} className="mt-4 mx-4" />
    </div>
  )
})

export default HubContent
