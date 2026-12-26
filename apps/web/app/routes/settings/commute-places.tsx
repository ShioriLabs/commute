import { CaretRightIcon, LockSimpleIcon } from '@phosphor-icons/react'
import { useMemo, useState } from 'react'
import { clampMinutes, clearCommutePlaces, formatMinuteOfDay, NO_PLACES, PLACE_LABELS, useCommutePlaces, writeCommutePlaces, type CommutePlace, type CommutePlaces, type PlaceLabel } from 'utils/commute-places'
import { haptic } from 'utils/haptics'
import { splitSponsor } from 'utils/labels'
import BackTitlePage from '~/components/back-title-page'
import Segmented from '~/components/fare-sheet/criteria/segmented'
import TimeOfDaySheet from '~/components/fare-sheet/criteria/time-of-day-sheet'
import { resolveStationId, toPickableStations } from '~/components/fare-sheet/pickable-station'
import StationPickerDialog from '~/components/fare-sheet/station-picker'
import PageMain from '~/components/page-main'
import { SettingsGroup } from '~/components/settings-sheet/settings-item'
import { usePageClose } from '~/hooks/page-close'
import { useSearchables } from '~/hooks/use-searchables'

export function meta() {
  return [
    { title: 'Rumah & Tujuan - Commute' }
  ]
}

type End = 'home' | 'other'

const LABELS = Object.entries(PLACE_LABELS).map(([value, label]) => ({ value: value as PlaceLabel, label }))

const ROW = 'px-4 py-3 min-h-14 flex items-center gap-3'
const FIELD = 'h-10 rounded-lg bg-ground text-center font-bold figure focus:outline-2 focus:outline-brand/60'

function TimeRow({ label, value, onPick }: { label: string, value: number, onPick: () => void }) {
  return (
    <li>
      <button type="button" onClick={onPick} className={`${ROW} w-full text-left cursor-pointer`}>
        <span className="flex-1 min-w-0 text-base font-semibold leading-5">{label}</span>
        <span className="text-base font-bold figure">{formatMinuteOfDay(value)}</span>
        <CaretRightIcon weight="bold" className="w-4 h-4 shrink-0 text-slate-500" />
      </button>
    </li>
  )
}

function PlaceRows({ label, place, name, onPick, onMinutes }: {
  label: string
  place: CommutePlace | null
  name: string | null
  onPick: () => void
  onMinutes: (minutes: number) => void
}) {
  /** What is being typed, which may be empty. */
  const [draft, setDraft] = useState<string | null>(null)
  const minutesLabel = `Waktu dari ${label} ke ${name ? splitSponsor(name).name : 'stasiun'}`
  return (
    <>
      <li>
        <button type="button" onClick={onPick} className={`${ROW} w-full text-left cursor-pointer`}>
          <span className="flex-1 min-w-0 flex flex-col">
            <span className="text-xs font-semibold text-slate-600">{`Stasiun dekat ${label.toLowerCase()}`}</span>
            <span className="text-base font-semibold leading-5 truncate">{place ? name ?? place.stationId : 'Pilih stasiun'}</span>
          </span>
          <CaretRightIcon weight="bold" className="w-4 h-4 shrink-0 text-slate-500" />
        </button>
      </li>
      {place
        ? (
            <li>
              <label className={ROW}>
                <span className="flex-1 min-w-0 flex flex-col">
                  <span className="text-base font-semibold leading-5">{minutesLabel}</span>
                  <span className="text-xs font-semibold text-slate-600">Hitung sampai peron ya</span>
                </span>
                <span className="shrink-0 flex items-center gap-2 text-base font-semibold">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={2}
                    value={draft ?? place.minutes}
                    onChange={(event) => {
                      const digits = event.target.value.replace(/\D/g, '')
                      setDraft(digits)
                      if (digits !== '') onMinutes(clampMinutes(Number(digits)))
                    }}
                    onBlur={() => setDraft(null)}
                    className={`${FIELD} w-16`}
                  />
                  mnt
                </span>
              </label>
            </li>
          )
        : null}
    </>
  )
}

export default function CommutePlacesSettingsPage() {
  const handleBack = usePageClose('/settings')
  const places = useCommutePlaces()
  const { searchables } = useSearchables()
  const stations = useMemo(() => toPickableStations(searchables), [searchables])
  const [picking, setPicking] = useState<End>('home')
  const [pickerOpen, setPickerOpen] = useState(false)
  // Kept while the sheet closes, or its title changes on the way out.
  const [time, setTime] = useState<'startsAt' | 'endsAt'>('startsAt')
  const [timeOpen, setTimeOpen] = useState(false)
  const openTime = (which: typeof time) => {
    setTime(which)
    setTimeOpen(true)
  }

  const update = (change: Partial<CommutePlaces>) => writeCommutePlaces({ ...places, ...change })
  const nameOf = (place: CommutePlace | null) => (place ? resolveStationId(stations, place.stationId)?.name ?? null : null)
  const label = PLACE_LABELS[places.label]
  const same = places.home && places.other && places.home.stationId === places.other.stationId

  const rowsOf = (end: End, name: string) => (
    <PlaceRows
      label={name}
      place={places[end]}
      name={nameOf(places[end])}
      onPick={() => {
        setPicking(end)
        setPickerOpen(true)
      }}
      onMinutes={minutes => update({ [end]: { ...places[end], minutes } })}
    />
  )

  return (
    <PageMain className="bg-ground w-full min-h-screen pb-8">
      <BackTitlePage title="Rumah & Tujuan" onBack={handleBack}>
        <div className="max-w-3xl mx-auto flex flex-col gap-4">
          <SettingsGroup>{rowsOf('home', 'Rumah')}</SettingsGroup>
          <div className="mx-4">
            <Segmented label="Tujuan" options={LABELS} value={places.label} onChange={value => update({ label: value })} />
          </div>
          <SettingsGroup>
            {rowsOf('other', label)}
            <TimeRow label="Jam Masuk" value={places.startsAt} onPick={() => openTime('startsAt')} />
            <TimeRow label="Jam Pulang" value={places.endsAt} onPick={() => openTime('endsAt')} />
          </SettingsGroup>
          {same
            ? <p role="alert" className="mx-4 p-4 rounded-2xl bg-amber-50 text-amber-950 text-sm font-semibold">{`Stasiun rumah sama ${label.toLowerCase()} kamu sama, pilih yang beda ya`}</p>
            : null}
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
      <StationPickerDialog
        open={pickerOpen}
        title={`Stasiun dekat ${picking === 'home' ? 'rumah' : label.toLowerCase()}`}
        stations={stations}
        selectedId={places[picking]?.stationId ?? null}
        onClose={() => setPickerOpen(false)}
        onSelect={station => update({ [picking]: { stationId: station.id, minutes: clampMinutes(places[picking]?.minutes ?? Number.NaN) } })}
      />
      <TimeOfDaySheet
        open={timeOpen}
        title={time === 'startsAt' ? 'Jam Masuk' : 'Jam Pulang'}
        word={time === 'startsAt' ? 'masuk' : 'pulang'}
        value={places[time]}
        onSelect={value => update({ [time]: value })}
        onClose={() => setTimeOpen(false)}
      />
    </PageMain>
  )
}
