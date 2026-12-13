import { OPERATORS } from '@commute/constants'
import { memo, useMemo } from 'react'
import { CaretRightIcon } from '@phosphor-icons/react'
import useSWR from 'swr'
import type { StandardResponse } from '@schema/response'
import type { Hub } from '@commute/schemas'
import { fetcher } from 'utils/fetcher'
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

export function HubContentSkeleton() {
  return (
    <ul className="max-w-3xl mx-auto px-4 animate-pulse">
      <li className="rounded-2xl bg-stone-900/4 divide-y divide-white">
        {[0, 1, 2].map(i => (
          <div key={i} className="px-4 py-4">
            <div className="h-4 w-40 bg-slate-200 rounded" />
          </div>
        ))}
      </li>
    </ul>
  )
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
const HubContent = memo(function HubContent({ hub }: { hub: Hub }) {
  const { lines: resolveLines } = useLines()

  return (
    <div className="max-w-3xl mx-auto px-4 flex flex-col gap-4">
      {groupByOperator(hub.members).map((group) => {
        const Vehicle = memberVehicleIcon(group.members[0]!)
        return (
          <section key={group.operator} className="flex flex-col gap-1.5">
            <h3 className="px-4 flex items-center gap-1.5 text-xs font-bold text-slate-500 uppercase tracking-wide">
              <Vehicle weight="fill" className="w-4 h-4" />
              {OPERATORS[group.operator as keyof typeof OPERATORS]?.name ?? group.operator}
            </h3>
            {/* Translucent, not stone-100: same grey on white, but lets the desktop card's wash through */}
            <ul className="rounded-2xl bg-stone-900/4 divide-y divide-white overflow-hidden">
              {group.members.map((member) => {
                const { name, sponsor } = splitSponsor(member.name)
                const lines = resolveLines(sortLineKeysForDisplay(member.lines, member.operator))
                const { list, item } = roundelList(lines.length, 'SM')
                return (
                  <li key={member.id}>
                    <PaneLink
                      pane={{ kind: 'station', operator: member.operator, code: member.code }}
                      className="px-4 py-3 flex items-center gap-3"
                    >
                      <div className="flex-1 min-w-0 flex flex-col">
                        <span className="font-bold text-base leading-5 truncate">{name}</span>
                        {sponsor && <span className="text-xs font-semibold text-slate-500 truncate">{sponsor}</span>}
                      </div>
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
                      <CaretRightIcon weight="bold" className="w-4 h-4 text-slate-400 shrink-0" />
                    </PaneLink>
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
    </div>
  )
})

export default HubContent
