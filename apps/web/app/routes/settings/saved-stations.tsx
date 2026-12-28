import { OPERATORS } from '@commute/constants'
import { ArrowCircleRightIcon, ArrowRightIcon, CaretDownIcon, CaretUpIcon, MinusCircleIcon } from '@phosphor-icons/react'
import type { StandardResponse } from '@schema/response'
import type { Station } from '@commute/schemas'
import { useState, useEffect, type ReactNode } from 'react'
import useSWR from 'swr'
import { commuteUseOf, confirmUnsave, DIRECTION_LABELS, useCommutePlaces } from 'utils/commute-places'
import { fetcher } from 'utils/fetcher'
import { entryKey, isSavedRoute, moveEntry, readSavedEntries, writeSavedEntries, type SavedEntry, type SavedRoute } from 'utils/saved-stations'
import { useSearchables } from '~/hooks/use-searchables'
import BackTitlePage from '~/components/back-title-page'
import { StationRoundels, useStationLines } from '~/components/station-roundels'
import { splitSponsor } from 'utils/labels'
import PageMain from '../../components/page-main'
import { usePageClose } from '~/hooks/page-close'

export function meta() {
  return [
    { title: 'Stasiun & Rute Disimpan - Commute' }
  ]
}

interface ItemProps {
  id: string
  isSaved: boolean
  onSaveButtonClick: (id: string) => void
  /** The ends disable a chevron, never wrap. */
  isFirst: boolean
  isLast: boolean
  onMove: (id: string, offset: -1 | 1) => void
}

interface SavedStationObject {
  entry: SavedEntry
  id: string
  isSaved: boolean
}

const operatorName = (operator?: string) => (operator ? (OPERATORS as Record<string, { name: string }>)[operator]?.name ?? operator : '')

function RowSkeleton() {
  return (
    <li className="animate-pulse pl-4 pr-2 py-3 flex items-center gap-3">
      <div className="flex-1">
        <div className="h-4 w-40 bg-slate-200 rounded" />
        <div className="h-3 w-24 mt-1.5 bg-slate-200 rounded" />
      </div>
      <div className="w-6 h-6 bg-slate-200 rounded-full" />
    </li>
  )
}

/** The text, then move and remove. A removed row offers undo until the page is left. */
function ItemRow({ label, removedLabel, id, isSaved, isFirst, isLast, onMove, onSaveButtonClick, children }: ItemProps & {
  label: string
  removedLabel: ReactNode
  children: ReactNode
}) {
  if (!isSaved) {
    return (
      <li className="pl-4 pr-2 py-3 flex items-center gap-3 min-h-16">
        <span className="flex-1 min-w-0 flex items-center gap-1 text-sm font-semibold text-slate-600">
          <span className="min-w-0 truncate">{removedLabel}</span>
          <span className="shrink-0">dihapus</span>
        </span>
        <button
          type="button"
          onClick={() => onSaveButtonClick(id)}
          aria-label={`Urungkan hapus ${label}`}
          className="px-2 h-9 shrink-0 text-sm font-bold text-brand cursor-pointer"
        >
          Urungkan
        </button>
      </li>
    )
  }
  return (
    <li className="pl-4 pr-2 py-3 flex items-center gap-3 min-h-16">
      {children}
      <div className="flex flex-col shrink-0 -my-1">
        <button
          type="button"
          onClick={() => onMove(id, -1)}
          disabled={isFirst}
          aria-label={`Naikkan ${label}`}
          className="w-8 h-6 flex items-center justify-center text-slate-600 cursor-pointer disabled:cursor-default disabled:text-slate-300"
        >
          <CaretUpIcon weight="bold" className="w-5 h-5" />
        </button>
        <button
          type="button"
          onClick={() => onMove(id, 1)}
          disabled={isLast}
          aria-label={`Turunkan ${label}`}
          className="w-8 h-6 flex items-center justify-center text-slate-600 cursor-pointer disabled:cursor-default disabled:text-slate-300"
        >
          <CaretDownIcon weight="bold" className="w-5 h-5" />
        </button>
      </div>
      <button
        type="button"
        onClick={() => onSaveButtonClick(id)}
        aria-label={`Hapus ${label}`}
        className="w-9 h-9 -ml-1 shrink-0 flex items-center justify-center cursor-pointer"
      >
        <MinusCircleIcon weight="fill" className="w-6 h-6 text-red-500" />
      </button>
    </li>
  )
}

function SavedStationItem(props: ItemProps) {
  const [operator, code] = props.id.split(/-/g) as [string, string]
  const station = useSWR<StandardResponse<Station>>(new URL(`/stations/${operator}/${code}`, import.meta.env.VITE_API_BASE_URL).href, fetcher)
  const data = station.data?.data
  const lines = useStationLines(operator, code, data?.lines ?? [])

  if (station.isLoading) return <RowSkeleton />
  if (station.error || !data) return null

  // The sponsor stays with the name.
  const { name, sponsor } = splitSponsor(data.name)
  return (
    <ItemRow {...props} label={data.name} removedLabel={name}>
      <div className="flex-1 min-w-0 flex flex-col">
        <span className="font-bold text-base leading-5 truncate">{name}</span>
        {sponsor && <span className="text-xs font-semibold text-slate-600 truncate">{sponsor}</span>}
        <span className="text-xs font-semibold text-slate-600 truncate">{operatorName(data.operator)}</span>
      </div>
      <StationRoundels lines={lines} operator={operator} size="SM" />
    </ItemRow>
  )
}

/** A pair on one line. */
function InlinePair({ from, to }: { from: string, to: string }) {
  return (
    <span className="flex items-center gap-1 min-w-0">
      <span className="truncate">{from}</span>
      <ArrowRightIcon weight="bold" aria-hidden className="w-4 h-4 shrink-0" />
      <span className="sr-only">ke</span>
      <span className="truncate">{to}</span>
    </span>
  )
}

/** Names come from the search index, already cached. */
function SavedRouteItem({ route, ...props }: ItemProps & { route: SavedRoute }) {
  const { searchables, isLoading } = useSearchables()
  const lookup = (stationId: string) => searchables.find(item => item.type === 'STATION' && item.data?.['station-id'] === stationId)
  const use = commuteUseOf(useCommutePlaces(), route.from, route.to)
  const from = lookup(route.from)
  const to = lookup(route.to)

  if (!from || !to) {
    if (isLoading) return <RowSkeleton />
    // Fall back to the ids, so a closed station can still be removed.
    const fallback = <InlinePair from={route.from} to={route.to} />
    return (
      <ItemRow {...props} label={`rute ${route.from} ke ${route.to}`} removedLabel={fallback}>
        <div className="flex-1 min-w-0 flex flex-col">
          <span className="font-bold text-base leading-5 truncate">{fallback}</span>
          <span className="text-xs font-semibold text-slate-600">Stasiun tidak ditemukan</span>
        </div>
      </ItemRow>
    )
  }

  const fromName = splitSponsor(from.title).name
  const toName = splitSponsor(to.title).name
  return (
    <ItemRow {...props} label={`rute ${from.title} ke ${to.title}`} removedLabel={<InlinePair from={fromName} to={toName} />}>
      <div className="flex-1 min-w-0 flex flex-col">
        <span className="font-bold text-base leading-5 truncate">{fromName}</span>
        <span className="flex items-center gap-1.5 font-bold text-base leading-5 min-w-0">
          <ArrowCircleRightIcon weight="fill" aria-hidden className="w-5 h-5 shrink-0 text-brand" />
          <span className="truncate">{toName}</span>
        </span>
        <span className="text-xs font-semibold text-slate-600">{use ? `Rute ${DIRECTION_LABELS[use]}` : 'Rute'}</span>
      </div>
    </ItemRow>
  )
}

export default function SavedStationsSettingsPage() {
  const handleBack = usePageClose('/settings')
  const [stations, setStations] = useState<SavedStationObject[]>([])
  const [isReady, setIsReady] = useState(false)
  const [isDirty, setIsDirty] = useState(false)

  useEffect(() => {
    setStations(readSavedEntries().map(entry => ({ entry, id: entryKey(entry), isSaved: true })))
    setIsReady(true)
  }, [])

  useEffect(() => {
    return () => {
      if (isDirty) {
        writeSavedEntries(stations.filter(station => station.isSaved).map(station => station.entry))
      }
    }
  }, [isDirty, stations])

  const handleSaveStationButton = (id: string) => {
    const removed = stations.find(station => station.id === id && station.isSaved)?.entry
    if (removed && isSavedRoute(removed) && !confirmUnsave(removed.from, removed.to)) return
    setStations(prevStations =>
      prevStations.map(station =>
        station.id === id
          ? { ...station, isSaved: !station.isSaved }
          : station
      )
    )

    setIsDirty(true)
  }

  /** Saved on leaving, like any other change. */
  const handleMove = (id: string, offset: -1 | 1) => {
    setStations((prevStations) => {
      const from = prevStations.findIndex(station => station.id === id)
      return from === -1 ? prevStations : moveEntry(prevStations, from, from + offset)
    })
    setIsDirty(true)
  }

  return (
    <PageMain className="bg-ground w-full min-h-screen pb-8">
      <BackTitlePage title="Disimpan" onBack={handleBack}>
        <div className="max-w-3xl mx-auto">
          {!isReady
            ? (
                <div className="flex items-center justify-center p-8">
                  <div className="rounded-full border-4 border-slate-600 border-t-transparent w-12 h-12 m-auto animate-spin" aria-label="Memuat data..." />
                </div>
              )
            : stations.length > 0
              ? (
                  <>
                    <ul className="mx-4 rounded-2xl bg-stone-100 divide-y divide-gap">
                      {stations.map((station, index) => {
                        const props = {
                          id: station.id,
                          isSaved: station.isSaved,
                          onSaveButtonClick: handleSaveStationButton,
                          isFirst: index === 0,
                          isLast: index === stations.length - 1,
                          onMove: handleMove
                        }
                        return isSavedRoute(station.entry)
                          ? <SavedRouteItem key={station.id} route={station.entry} {...props} />
                          : <SavedStationItem key={station.id} {...props} />
                      })}
                    </ul>
                    <p className="px-8 pt-4 text-xs text-slate-600">Perubahan disimpan waktu kamu keluar dari halaman ini</p>
                  </>
                )
              : <p className="px-8 py-4 text-sm font-semibold text-slate-600">Tidak ada stasiun atau rute disimpan</p>}
        </div>
      </BackTitlePage>
    </PageMain>
  )
}
