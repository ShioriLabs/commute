import type { ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { ArrowCircleRightIcon, CaretRightIcon, MagnifyingGlassIcon, NavigationArrowIcon } from '@phosphor-icons/react'
import { StationCard } from '~/routes/home'
import SavedRouteCard from '~/components/saved-route-card'
import { StationRoundels, useStationLines } from '~/components/station-roundels'
import { useStationHeader } from '~/components/station-content'
import { splitSponsor } from 'utils/labels'

const PINK = '#F55875'
const SAVED: Array<{ kind: 'station', id: string } | { kind: 'route', from: string, to: string, fromName: string, toName: string, color: string }> = [
  { kind: 'route', from: 'KCI-CKR', to: 'KCI-SUD', fromName: 'Cikarang', toName: 'Sudirman', color: '#22B5EA' },
  { kind: 'station', id: 'KCI-MRI' },
  { kind: 'station', id: 'MRTJ-DKA' },
  { kind: 'station', id: 'TJ-H00067P' },
  { kind: 'station', id: 'LRTJBDB-DKA' }
]

function useStation(id: string) {
  const [op, code] = id.split('-') as [string, string]
  const { header } = useStationHeader(op, code)
  const lines = useStationLines(op, code, header.lines)
  return { op, lines, ...splitSponsor(header.name ?? '…') }
}

// Search trigger + OTW, as Temukan's top row.
function SearchRow() {
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 h-12 rounded-full bg-white shadow-lg ring-1 ring-black/5 flex items-center gap-3 px-4 text-slate-500">
        <MagnifyingGlassIcon weight="bold" className="w-5 h-5" />
        Cari stasiun atau lin
      </div>
      <div className="h-12 px-5 rounded-full shadow-lg flex items-center gap-2 font-bold text-white" style={{ background: PINK }}>
        <NavigationArrowIcon weight="fill" className="w-5 h-5 -scale-x-100" />
        OTW
      </div>
    </div>
  )
}

// 1: chips
function StationChip({ id }: { id: string }) {
  const s = useStation(id)
  return (
    <span className="shrink-0 h-10 pl-3 pr-2 rounded-full bg-white shadow-md ring-1 ring-black/5 flex items-center gap-2 text-sm font-bold">
      {s.name}
      <StationRoundels lines={s.lines} operator={s.op} size="SM" />
    </span>
  )
}

function Chips() {
  return (
    <div className="flex gap-2 overflow-hidden [mask-image:linear-gradient(to_right,black_85%,transparent)]">
      {SAVED.map((e, i) => e.kind === 'station'
        ? <StationChip key={i} id={e.id} />
        : (
            <span key={i} className="shrink-0 h-10 px-3 rounded-full bg-white shadow-md ring-1 ring-black/5 flex items-center gap-1.5 text-sm font-bold">
              {e.fromName}
              <ArrowCircleRightIcon weight="fill" className="w-4 h-4" style={{ color: e.color }} />
              {e.toName}
            </span>
          ))}
    </div>
  )
}

// 2: compact floating cards
function CompactStation({ id }: { id: string }) {
  const s = useStation(id)
  return (
    <li className="px-4 py-3 flex items-center gap-3">
      <span className="flex-1 min-w-0 flex flex-col">
        <span className="font-bold leading-5 truncate">{s.name}</span>
        {s.sponsor && <span className="text-xs font-semibold text-slate-500 truncate">{s.sponsor}</span>}
      </span>
      <StationRoundels lines={s.lines} operator={s.op} size="SM" />
      <CaretRightIcon weight="bold" className="w-4 h-4 text-slate-400 shrink-0" />
    </li>
  )
}

function Compact() {
  return (
    <div className="rounded-2xl bg-white/95 backdrop-blur shadow-lg ring-1 ring-black/5 overflow-hidden">
      <div className="px-4 pt-3 pb-1 text-xs font-bold text-slate-500">Disimpan</div>
      <ul className="divide-y divide-stone-100">
        {SAVED.map((e, i) => e.kind === 'station'
          ? <CompactStation key={i} id={e.id} />
          : (
              <li key={i} className="px-4 py-3 flex items-center gap-3">
                <span className="flex-1 min-w-0 flex flex-col font-bold leading-5">
                  <span>{e.fromName}</span>
                  <span className="flex items-center gap-1.5">
                    <ArrowCircleRightIcon weight="fill" className="w-4 h-4" style={{ color: e.color }} />
                    {e.toName}
                  </span>
                </span>
                <span className="text-right">
                  <span className="block text-lg font-bold text-emerald-700 leading-5">9 mnt lagi</span>
                  <span className="text-xs font-semibold text-slate-500">20.43 → 21.55</span>
                </span>
              </li>
            ))}
      </ul>
    </div>
  )
}

// 3: the real feed cards, floating and scrolling
function Full() {
  return (
    <div className="max-h-[calc(100vh-7rem)] overflow-y-auto rounded-2xl">
      <ul className="flex flex-col gap-5 pb-4">
        <li className="rounded-2xl bg-[#FFF8F8]/95 backdrop-blur shadow-lg pb-4"><SavedRouteCard from="KCI-CKR" to="KCI-SUD" /></li>
        <li className="rounded-2xl bg-[#FFF8F8]/95 backdrop-blur shadow-lg pb-4"><ul><StationCard stationId="KCI-MRI" /></ul></li>
        <li className="rounded-2xl bg-[#FFF8F8]/95 backdrop-blur shadow-lg pb-4"><ul><StationCard stationId="MRTJ-DKA" /></ul></li>
      </ul>
    </div>
  )
}

const BODY: Record<string, () => ReactNode> = { chips: Chips, compact: Compact, full: Full }

export default function Scratchpad() {
  const [params] = useSearchParams()
  const Body = BODY[params.get('v') ?? 'compact'] ?? Compact
  return (
    <div className="h-screen relative">
      <iframe title="map" src="/map?embed=true" className="absolute inset-0 w-full h-full border-0" />
      {/* Covers the map's own floating pill while sketching. */}
      <div className="absolute top-4 left-4 w-[400px] flex flex-col gap-3">
        <SearchRow />
        <Body />
      </div>
    </div>
  )
}
