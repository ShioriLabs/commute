import { ArrowCircleRightIcon, CaretRightIcon, LockSimpleIcon } from '@phosphor-icons/react'
import clsx from 'clsx'
import { useMemo, useState } from 'react'
import { clearCommutePlaces, commuteEndsOf, DIRECTION_LABELS, formatMinuteOfDay, NO_PLACES, saveCommute, useCommutePlaces, writeCommutePlaces, type CommuteDirection, type CommutePlaces } from 'utils/commute-places'
import { haptic } from 'utils/haptics'
import { splitSponsor } from 'utils/labels'
import { entryKey, isSavedRoute, useSavedEntries } from 'utils/saved-stations'
import BackTitlePage from '~/components/back-title-page'
import { resolveStationId, toPickableStations, type PickableStation } from '~/components/fare-sheet/pickable-station'
import type { PickableRoute } from '~/components/fare-sheet/saved-route-sheet'
import PageMain from '~/components/page-main'
import CommuteRouteSheet from '~/components/settings-sheet/commute-route-sheet'
import { SettingsGroup } from '~/components/settings-sheet/settings-item'
import { usePageClose } from '~/hooks/page-close'
import { useSearchables } from '~/hooks/use-searchables'

export function meta() {
  return [
    { title: 'Rumah & Tujuan - Commute' }
  ]
}

/** Monday first. `day` is as in Date. */
const DAYS = [
  { day: 1, short: 'Sen', name: 'Senin' },
  { day: 2, short: 'Sel', name: 'Selasa' },
  { day: 3, short: 'Rab', name: 'Rabu' },
  { day: 4, short: 'Kam', name: 'Kamis' },
  { day: 5, short: 'Jum', name: 'Jumat' },
  { day: 6, short: 'Sab', name: 'Sabtu' },
  { day: 0, short: 'Min', name: 'Minggu' }
]

function DaysRow({ label, value, onChange }: { label: string, value: number[], onChange: (days: number[]) => void }) {
  return (
    <li className="px-4 py-3 flex flex-col gap-2">
      <span className="text-base font-semibold leading-5">{label}</span>
      <div role="group" aria-label={label} className="grid grid-cols-7 gap-1">
        {DAYS.map(({ day, short, name }) => {
          const chosen = value.includes(day)
          return (
            <button
              key={day}
              type="button"
              aria-pressed={chosen}
              title={name}
              onClick={() => {
                haptic()
                onChange(chosen ? value.filter(other => other !== day) : [...value, day].sort())
              }}
              className={clsx(
                'h-10 rounded-lg text-sm font-bold cursor-pointer transition-colors duration-150',
                chosen ? 'bg-rose-100 text-rose-800' : 'bg-ground text-slate-600'
              )}
            >
              {short}
            </button>
          )
        })}
      </div>
    </li>
  )
}

/** One direction at a glance. A tap edits it. */
function RouteRow({ direction, places, stations, savedKeys, onEdit }: {
  direction: CommuteDirection
  places: CommutePlaces
  stations: PickableStation[]
  savedKeys: ReadonlySet<string>
  onEdit: () => void
}) {
  const { from, to, minutes } = commuteEndsOf(places, direction)
  const deleted = from && to && from !== to && !savedKeys.has(entryKey({ type: 'ROUTE', from, to }))
  const nameOf = (id: string | null) => (id ? splitSponsor(resolveStationId(stations, id)?.name ?? id).name : 'Pilih stasiun')
  const detail = direction === 'HOME'
    ? from && `${minutes} mnt ke stasiun`
    : [from && `${minutes} mnt dari rumah`, places.other && `${places.other.minutes} mnt ke tujuan`].filter(Boolean).join(', ')
  return (
    <li>
      <button type="button" onClick={onEdit} className="w-full px-4 py-3 flex items-center gap-3 text-left cursor-pointer">
        <span className="flex-1 min-w-0 flex flex-col">
          <span className="text-xs font-semibold text-slate-600">{DIRECTION_LABELS[direction]}</span>
          <span className="text-base font-bold leading-5 truncate">{nameOf(from)}</span>
          {from || to
            ? (
                <span className="flex items-center gap-1.5 text-base font-bold leading-5">
                  <ArrowCircleRightIcon weight="fill" aria-hidden className="w-5 h-5 shrink-0 text-brand" />
                  <span className="sr-only">ke</span>
                  <span className="truncate">{nameOf(to)}</span>
                </span>
              )
            : null}
          {detail ? <span className="mt-1 text-xs font-semibold text-slate-600">{detail}</span> : null}
          {from && from === to ? <span className="mt-1 text-xs font-bold text-amber-800">Stasiunnya sama, pilih yang beda ya</span> : null}
          {deleted ? <span className="mt-1 text-xs font-bold text-amber-800">Udah dihapus dari Disimpan</span> : null}
        </span>
        <span className="sr-only">{direction === 'OUT' ? 'Jam Masuk' : 'Jam Pulang'}</span>
        <span className="text-base font-bold figure">{formatMinuteOfDay(direction === 'OUT' ? places.startsAt : places.endsAt)}</span>
        <CaretRightIcon weight="bold" className="w-4 h-4 shrink-0 text-slate-500" />
      </button>
    </li>
  )
}

export default function CommutePlacesSettingsPage() {
  const handleBack = usePageClose('/settings')
  const places = useCommutePlaces()
  const { searchables } = useSearchables()
  const stations = useMemo(() => toPickableStations(searchables), [searchables])
  // Kept while the sheet closes, or its title changes on the way out.
  const [editing, setEditing] = useState<CommuteDirection>('OUT')
  const [editOpen, setEditOpen] = useState(false)
  const entries = useSavedEntries()
  const savedKeys = useMemo(() => new Set(entries.map(entryKey)), [entries])
  const routes = useMemo(() => entries.filter(isSavedRoute).flatMap((route): PickableRoute[] => {
    const from = resolveStationId(stations, route.from)
    const to = resolveStationId(stations, route.to)
    return from && to ? [{ from, to }] : []
  }), [entries, stations])

  const update = (change: Partial<CommutePlaces>) => writeCommutePlaces({ ...places, ...change })

  return (
    <PageMain className="bg-ground w-full min-h-screen pb-8">
      <BackTitlePage title="Rumah & Tujuan" onBack={handleBack}>
        <div className="max-w-3xl mx-auto flex flex-col gap-4">
          <SettingsGroup>
            {(['OUT', 'HOME'] as const).map(direction => (
              <RouteRow
                key={direction}
                direction={direction}
                places={places}
                stations={stations}
                savedKeys={savedKeys}
                onEdit={() => {
                  setEditing(direction)
                  setEditOpen(true)
                }}
              />
            ))}
          </SettingsGroup>
          <SettingsGroup>
            <DaysRow label="Hari Berangkat" value={places.days} onChange={days => update({ days })} />
            <li>
              <label className="px-4 py-3 min-h-14 flex items-center gap-3 text-base font-semibold cursor-pointer">
                <span className="flex-1 min-w-0">Tanggal Merah Juga Masuk</span>
                <input
                  type="checkbox"
                  role="switch"
                  checked={places.holidays}
                  onChange={event => update({ holidays: event.target.checked })}
                  className="w-5 h-5 shrink-0 accent-brand cursor-pointer"
                />
              </label>
            </li>
          </SettingsGroup>
          <p className="px-8 flex items-start gap-2 text-xs font-semibold text-slate-600">
            <span className="h-lh flex items-center shrink-0"><LockSimpleIcon weight="fill" aria-hidden className="w-4 h-4" /></span>
            Rumah & Tujuan Kamu cuma disimpan di perangkat ini dan gak disimpan di server Commute
          </p>
          {places !== NO_PLACES
            ? (
                <button
                  type="button"
                  onClick={() => {
                    haptic()
                    clearCommutePlaces()
                  }}
                  className="mx-4 px-4 py-3.5 rounded-2xl bg-stone-100 text-base font-semibold text-rose-700 text-left cursor-pointer"
                >
                  Hapus Semua
                </button>
              )
            : null}
        </div>
      </BackTitlePage>
      <CommuteRouteSheet
        open={editOpen}
        direction={editing}
        places={places}
        stations={stations}
        routes={routes}
        onSave={saveCommute}
        onClose={() => setEditOpen(false)}
      />
    </PageMain>
  )
}
