import { ArrowCircleRightIcon, CaretRightIcon } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { clampMinutes, commuteEndsOf, DIRECTION_LABELS, formatMinuteOfDay, withBack, withRoute, type CommuteDirection, type CommutePlaces } from 'utils/commute-places'
import { haptic } from 'utils/haptics'
import { splitSponsor } from 'utils/labels'
import CriteriaSheetShell from '~/components/fare-sheet/criteria/criteria-sheet-shell'
import TimeOfDaySheet from '~/components/fare-sheet/criteria/time-of-day-sheet'
import { resolveStationId, type PickableStation } from '~/components/fare-sheet/pickable-station'
import SavedRouteSheet, { type PickableRoute } from '~/components/fare-sheet/saved-route-sheet'
import StationPickerDialog from '~/components/fare-sheet/station-picker'
import { SettingsGroup } from './settings-item'

type End = 'from' | 'to'

const ROW = 'px-4 py-3 min-h-14 flex items-center gap-3'

function StationRow({ name, end, onPick }: { name: string | null, end: End, onPick: () => void }) {
  return (
    <button type="button" onClick={onPick} className="w-full min-h-11 px-4 flex items-center gap-1.5 text-left text-base font-bold cursor-pointer">
      <span className="sr-only">{end === 'from' ? 'Dari' : 'Ke'}</span>
      {end === 'to' ? <ArrowCircleRightIcon weight="fill" aria-hidden className="w-5 h-5 shrink-0 text-brand" /> : null}
      <span className="flex-1 min-w-0 truncate">{name ?? 'Pilih stasiun'}</span>
      <CaretRightIcon weight="bold" className="w-4 h-4 shrink-0 text-slate-500" />
    </button>
  )
}

function MinutesRow({ label, hint, value, onChange }: { label: string, hint?: string, value: number, onChange: (minutes: number) => void }) {
  /** What is being typed, which may be empty. */
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <li>
      <label className={ROW}>
        <span className="flex-1 min-w-0 flex flex-col">
          <span className="text-base font-semibold leading-5">{label}</span>
          {hint ? <span className="text-xs font-semibold text-slate-600">{hint}</span> : null}
        </span>
        <span className="shrink-0 flex items-center gap-2 text-base font-semibold">
          <input
            type="text"
            inputMode="numeric"
            maxLength={2}
            value={draft ?? value}
            onChange={(event) => {
              const digits = event.target.value.replace(/\D/g, '')
              setDraft(digits)
              if (digits !== '') onChange(clampMinutes(Number(digits)))
            }}
            onBlur={() => setDraft(null)}
            className="w-16 h-10 rounded-lg bg-ground text-center font-bold figure focus:outline-2 focus:outline-brand/60"
          />
          mnt
        </span>
      </label>
    </li>
  )
}

/** Edit one direction. Nothing changes until the button. */
export default function CommuteRouteSheet({ open, direction, places, stations, routes, onSave, onClose }: {
  open: boolean
  direction: CommuteDirection
  places: CommutePlaces
  stations: PickableStation[]
  /** Saved routes to fill from. */
  routes: PickableRoute[]
  onSave: (places: CommutePlaces) => void
  onClose: () => void
}) {
  const [draft, setDraft] = useState(places)
  // Kept while the picker closes, or its title changes on the way out.
  const [picking, setPicking] = useState<End>('from')
  const [nested, setNested] = useState<'station' | 'saved' | 'time' | null>(null)
  const closeNested = () => setNested(null)

  // Reset on opening, so a cancelled edit is gone.
  useEffect(() => {
    if (open) setDraft(places)
  }, [open, places])

  const out = direction === 'OUT'
  const title = DIRECTION_LABELS[direction]
  const ends = commuteEndsOf(draft, direction)
  const same = ends.from !== null && ends.from === ends.to
  const nameOf = (id: string | null) => (id ? splitSponsor(resolveStationId(stations, id)?.name ?? id).name : null)
  const timeKey = out ? 'startsAt' : 'endsAt'
  const timeLabel = out ? 'Jam Masuk' : 'Jam Pulang'

  const pick = (id: string) => {
    if (!out) return setDraft(withBack(draft, { [picking]: id }))
    const end = picking === 'from' ? 'home' : 'other'
    setDraft({ ...draft, [end]: { stationId: id, minutes: clampMinutes(draft[end]?.minutes ?? Number.NaN) } })
  }
  const setMinutes = (minutes: number) => {
    if (!out) setDraft(withBack(draft, { minutes }))
    else if (draft.home) setDraft({ ...draft, home: { ...draft.home, minutes } })
  }
  const stationRow = (end: End) => (
    <StationRow
      end={end}
      name={nameOf(ends[end])}
      onPick={() => {
        setPicking(end)
        setNested('station')
      }}
    />
  )

  return (
    <CriteriaSheetShell open={open} title={title} onClose={onClose}>
      <div className="pb-6 max-w-3xl mx-auto flex flex-col gap-3">
        <SettingsGroup>
          <li className="py-1.5">
            {stationRow('from')}
            {stationRow('to')}
          </li>
          {ends.from
            ? <MinutesRow label={`Waktu dari ${out ? 'rumah' : 'tujuan'} ke ${nameOf(ends.from)}`} hint="Hitung sampai peron ya" value={ends.minutes} onChange={setMinutes} />
            : null}
          {out && draft.other
            ? <MinutesRow label={`Waktu dari ${nameOf(ends.to)} ke tujuan`} value={draft.other.minutes} onChange={minutes => setDraft({ ...draft, other: { ...draft.other!, minutes } })} />
            : null}
          <li>
            <button type="button" onClick={() => setNested('time')} className={`${ROW} w-full text-left cursor-pointer`}>
              <span className="flex-1 min-w-0 text-base font-semibold leading-5">{timeLabel}</span>
              <span className="text-base font-bold figure">{formatMinuteOfDay(draft[timeKey])}</span>
              <CaretRightIcon weight="bold" className="w-4 h-4 shrink-0 text-slate-500" />
            </button>
          </li>
        </SettingsGroup>
        {same
          ? <p role="alert" className="mx-4 p-4 rounded-2xl bg-amber-50 text-amber-950 text-sm font-semibold">Stasiun awal dan tujuan kamu sama, pilih yang beda ya</p>
          : null}
        {routes.length > 0
          ? <button type="button" onClick={() => setNested('saved')} className="mx-auto px-4 h-10 text-sm font-bold text-rose-800 cursor-pointer">Isi dari rute tersimpan</button>
          : null}
        <div className="px-4">
          <button
            type="button"
            disabled={same}
            onClick={() => {
              haptic()
              onSave(draft)
              onClose()
            }}
            className="w-full rounded-full bg-brand text-white font-bold py-3.5 cursor-pointer disabled:opacity-50 disabled:cursor-default"
          >
            Atur
          </button>
        </div>
      </div>
      {/* Inside the shell, so closing one leaves this sheet open. */}
      <StationPickerDialog
        open={nested === 'station'}
        title={`${title} ${picking === 'from' ? 'dari' : 'ke'}`}
        stations={stations}
        selectedId={ends[picking]}
        onClose={closeNested}
        onSelect={station => pick(station.id)}
      />
      <SavedRouteSheet
        open={nested === 'saved'}
        title="Rute tersimpan"
        routes={routes}
        onSelect={(from, to) => setDraft(withRoute(draft, direction, from, to))}
        onClose={closeNested}
      />
      <TimeOfDaySheet
        open={nested === 'time'}
        title={timeLabel}
        word={out ? 'masuk' : 'pulang'}
        value={draft[timeKey]}
        onSelect={value => setDraft({ ...draft, [timeKey]: value })}
        onClose={closeNested}
      />
    </CriteriaSheetShell>
  )
}
