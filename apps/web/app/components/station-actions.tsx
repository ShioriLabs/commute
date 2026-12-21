import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import clsx from 'clsx'
import { NavigationArrowIcon, PushPinIcon, PushPinSlashIcon, XIcon } from '@phosphor-icons/react'
import { buildFareDestinationPath, buildFareOriginPath } from 'utils/fare-url'
import { IS_LITE } from '~/lib/build-mode'
import { readSavedStations, SAVED_ENTRIES_EVENT, toggleSavedStation } from 'utils/saved-stations'

interface Props {
  // The station's canonical API id (`KCI-MRI`). Null while it loads.
  stationId: string | null | undefined
  /*
   * Map-only: "Dari Sini"/"Ke Sini" pins this station as that end and primes
   * the map to pick the other. Without it the choices link to /fare.
   */
  onSelectDeparture?: (end: 'from' | 'to') => void
  // Between OTW and the pin, e.g. the full page's Jadwal link. Docked, it joins the pin's connected pair.
  extra?: ReactNode
  // Whether to show the pin. A TJ halte's page has only OTW.
  save?: boolean
  /*
   * `pill`: the one row everywhere in flow (the desktop map card is the master copy): a connected group of pills.
   * `dock`: riding above the map's bottom sheet (BottomSheet `dock`), so OTW
   * keeps its own width at the left, the pin sits at the right, and both are
   * raised off the map with an inset ring rather than a shadow, which the slide's
   * clip would cut off.
   */
  variant?: 'dock' | 'pill'
  /*
   * Controlled OTW, for when the trigger lives outside: the phone map's route
   * pill rides up with the sheet and becomes this station's OTW
   * (`hideTrigger`), so the row draws no OTW button of its own, only the pin,
   * and the choices open when the map says so. Uncontrolled everywhere else.
   */
  otwOpen?: boolean
  onOtwOpenChange?: (open: boolean) => void
  hideTrigger?: boolean
}

/*
 * A station's actions: OTW and the pin, plus whatever the page slots between
 * them.
 *
 * Planning a trip here has nothing to do with whether this station publishes a
 * timetable: TransJakarta publishes none at all, and its haltes are exactly the
 * ones a rider is most likely to be heading to.
 *
 * OTW asks which end this station is first, the same "Dari Sini" / "Ke Sini"
 * the search page's rows ask. The answer takes the row's own slot: OTW slides
 * the row up and out, the choices up into its place; X plays it back. Both sit
 * in one grid cell, so the slot is as tall as the taller one and nothing around
 * it moves. The row out of view is `inert`, so neither a tab nor a screen
 * reader can land on buttons nobody can see.
 */
export default function StationActions({ stationId, onSelectDeparture, extra, save = true, variant = 'pill', otwOpen: otwOpenProp, onOtwOpenChange, hideTrigger = false }: Props) {
  const [otwOpenState, setOtwOpenState] = useState(false)
  const controlled = otwOpenProp !== undefined
  const otwOpen = controlled ? otwOpenProp : otwOpenState
  const setOtwOpen = useCallback((open: boolean) => {
    if (controlled) onOtwOpenChange?.(open)
    else setOtwOpenState(open)
  }, [controlled, onOtwOpenChange])
  const [saved, setSaved] = useState(false)
  const dock = variant === 'dock'
  const pill = !dock

  // A different station (a hub switching sides) starts closed and re-reads its
  // pin. A controlled owner resets its own open state.
  useEffect(() => {
    setOtwOpenState(false)
  }, [stationId])
  // Lite has no home for a pin to show on.
  const canSave = save && !IS_LITE

  // Kept live: the phone's dock and its sheet's row are two of these on one station, and a pin in one shows in both.
  useEffect(() => {
    if (!canSave) return
    const read = () => setSaved(stationId ? readSavedStations().includes(stationId) : false)
    read()
    window.addEventListener(SAVED_ENTRIES_EVENT, read)
    return () => window.removeEventListener(SAVED_ENTRIES_EVENT, read)
  }, [canSave, stationId])

  const handleSave = useCallback(() => {
    if (!canSave || !stationId) return
    setSaved(toggleSavedStation(stationId).includes(stationId))
  }, [canSave, stationId])

  const canOtw = !!onSelectDeparture || !!stationId
  if (!canOtw && !canSave) return null

  // Docked they float over the map, so they cast the map pill's shadow (the slot pads for it).
  const raised = dock ? 'inset-ring-1 inset-ring-black/5 shadow-lg' : 'inset-ring-1 inset-ring-black/10 shadow-sm'
  // The in-flow row is a connected group: its corners come from `[data-connected]` (app.css), not classes.
  // Docked, only the right-hand pair (Jadwal and the pin) is.
  const connected = pill
  const shape = clsx('py-3', dock && 'rounded-full')
  const otwButton = canOtw && !hideTrigger
    ? (
        <button
          type="button"
          onClick={() => setOtwOpen(true)}
          aria-expanded={otwOpen}
          data-dock-morph={dock ? undefined : 'otw'}
          data-dock-otw={dock ? '' : undefined}
          className={clsx(
            'flex flex-row gap-2 justify-center items-center bg-brand text-white font-bold text-center text-sm cursor-pointer',
            shape,
            dock ? 'px-5' : 'w-full',
            dock && raised,
            pill && 'shadow-sm'
          )}
        >
          <NavigationArrowIcon className="w-5 h-5" weight="bold" mirrored aria-hidden />
          OTW
        </button>
      )
    : null

  const pin = canSave && stationId
    ? (
        <button
          type="button"
          onClick={handleSave}
          data-dock-morph={dock ? undefined : 'pin'}
          data-dock-pin={dock ? '' : undefined}
          data-saved={saved ? '' : undefined}
          aria-label={saved ? 'Hapus stasiun ini dari favorit' : 'Simpan stasiun ini ke favorit'}
          className={clsx(
            'inline-flex flex-row gap-2 justify-center items-center font-bold text-center text-sm cursor-pointer',
            'p-3',
            saved ? 'bg-brand text-white' : 'bg-white text-brand',
            raised
          )}
        >
          {saved
            ? <PushPinSlashIcon weight="bold" className="w-6 h-6" />
            : <PushPinIcon weight="bold" className="w-6 h-6" />}
        </button>
      )
    : null

  const row = dock
    ? (
        <>
          {otwButton}
          {extra || pin
            ? (
                <div data-connected="" className="ms-auto flex flex-row gap-0.75">
                  {extra}
                  {pin}
                </div>
              )
            : null}
        </>
      )
    : (
        <>
          {otwButton}
          {extra}
          {pin}
        </>
      )
  const group = connected ? { 'data-connected': '' } : {}
  if (!canOtw) return <div className={clsx('flex flex-row', connected ? 'gap-0.75' : 'gap-2')} {...group}>{row}</div>

  const choiceClass = clsx('flex flex-1 items-center justify-center bg-brand text-white font-bold text-center text-sm cursor-pointer', shape, raised)
  const ends = [
    { end: 'from' as const, label: 'Dari Sini', path: buildFareOriginPath(stationId) },
    { end: 'to' as const, label: 'Ke Sini', path: buildFareDestinationPath(stationId) }
  ]
  const choices = (
    <>
      {ends.map(({ end, label, path }) => {
        if (onSelectDeparture) {
          return (
            <button key={end} type="button" onClick={() => onSelectDeparture(end)} className={choiceClass}>
              {label}
            </button>
          )
        }
        return path ? <Link key={end} to={path} className={choiceClass}>{label}</Link> : null
      })}
      <button
        type="button"
        onClick={() => setOtwOpen(false)}
        aria-label="Batal OTW"
        className={clsx('flex items-center justify-center text-brand cursor-pointer', 'bg-white p-3', dock && 'rounded-full', raised)}
      >
        <XIcon weight="bold" className="w-6 h-6" />
      </button>
    </>
  )

  /*
   * The rows travel one button-gap apart (gap-2, 0.5rem) rather than edge to
   * edge, so they read as two rows passing instead of one block. Rounded like
   * the buttons so the clip doesn't cut square corners into them as they pass.
   *
   * The fades are shaped so the slot is never empty. Fading both alike left
   * each half-transparent at the same moment and the page's white flashed
   * through. Now the leaving row holds and fades late (delayed), mostly once
   * the clip has already taken it, while the arriving row fades in at once.
   * Everything rides --ease-ios-spring, the curve every other entrance in the
   * app uses.
   *
   * Per-row inline transitions, because the leaving and arriving roles swap on
   * every toggle and Tailwind's duration/delay can't differ per property.
   * Reduced motion uses `!` to beat the inline style.
   */
  const EASE = 'var(--ease-ios-spring)'
  const leaving = { transition: `translate 300ms ${EASE}, opacity 150ms ${EASE} 90ms` }
  const arriving = { transition: `translate 300ms ${EASE}, opacity 200ms ${EASE}` }
  const slide = clsx('col-start-1 row-start-1 flex flex-row motion-reduce:transition-none!', connected ? 'gap-0.75' : 'gap-2')
  return (
    <div
      // Pills cast shadows the swap's clip would cut; padding cancelled by a negative margin gives them room.
      // Docked, the room is the map's to tap through: only the buttons take pointers.
      className={clsx('grid overflow-hidden rounded-full', pill ? 'p-2 -m-2' : 'p-4 -m-4 pointer-events-none [&_button,&_a]:pointer-events-auto')}
      data-dock-root={dock ? '' : undefined}
      data-otw-open={otwOpen ? '' : undefined}
    >
      <div
        className={clsx(slide, otwOpen && '-translate-y-[calc(100%+0.5rem)] opacity-0')}
        style={otwOpen ? leaving : arriving}
        inert={otwOpen}
        {...group}
      >
        {row}
      </div>
      <div
        className={clsx(slide, !otwOpen && 'translate-y-[calc(100%+0.5rem)] opacity-0')}
        style={otwOpen ? arriving : leaving}
        inert={!otwOpen}
        {...group}
      >
        {choices}
      </div>
    </div>
  )
}
