import { useCallback, useEffect, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { NavigationArrowIcon, PushPinIcon, PushPinSlashIcon, XIcon } from '@phosphor-icons/react'
import { buildFareDestinationPath, buildFareOriginPath } from 'utils/fare-url'
import RouteLink from '~/components/route-link'
import { IS_LITE } from '~/lib/build-mode'
import { readSavedStations, SAVED_ENTRIES_EVENT, toggleSavedStation } from 'utils/saved-stations'

/** "Dari Sini" and "Ke Sini", here and in the search rows. Goes in a `[data-connected]` row. */
export const OTW_CHOICE = 'flex flex-1 items-center justify-center py-3 bg-brand text-white font-bold text-center text-sm cursor-pointer'

interface Props {
  /** The API's id (`KCI-MRI`). Null while loading. */
  stationId: string | null | undefined
  /** Map only: use this station as that end. Without it, open Temukan. */
  onSelectDeparture?: (end: 'from' | 'to') => void
  /** Between OTW and the pin, like the Jadwal link. Docked, it joins the pin. */
  extra?: ReactNode
  /** A TJ halte's page shows only OTW. */
  save?: boolean
  /**
   * `pill` in the page, `dock` above the map's sheet. A ring, not a shadow; the slide would cut a
   * shadow off.
   */
  variant?: 'dock' | 'pill'
  /** For when the map's route pill acts as OTW. This row then draws no OTW button. */
  otwOpen?: boolean
  onOtwOpenChange?: (open: boolean) => void
  hideTrigger?: boolean
}

/**
 * OTW, the pin and what the page adds. OTW swaps the row for "Dari Sini" and "Ke Sini". The hidden
 * row is `inert`.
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

  // A new station starts closed and reads its own pin.
  useEffect(() => {
    setOtwOpenState(false)
  }, [stationId])
  // Lite has nowhere to show a pin.
  const canSave = save && !IS_LITE

  // The dock and the page's row must agree.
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

  // Floating over the map, so cast its pill's shadow.
  const raised = dock ? 'inset-ring-1 inset-ring-edge/5 shadow-lg' : 'inset-ring-1 inset-ring-edge/10 shadow-sm'
  // Corners come from `[data-connected]` in app.css.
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
            saved ? 'bg-brand text-white' : 'bg-paper text-brand',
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

  const choiceClass = clsx(OTW_CHOICE, dock && 'rounded-full', raised)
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
        return path && stationId ? <RouteLink key={end} to={path} ask={{ [end]: stationId }} className={choiceClass}>{label}</RouteLink> : null
      })}
      <button
        type="button"
        onClick={() => setOtwOpen(false)}
        aria-label="Batal OTW"
        className={clsx('flex items-center justify-center text-brand cursor-pointer', 'bg-paper p-3', dock && 'rounded-full', raised)}
      >
        <XIcon weight="bold" className="w-6 h-6" />
      </button>
    </>
  )

  // The rows pass each other a gap apart. The old one fades late and the new one early, so the slot
  // is never empty. Inline, since the roles swap; reduced motion needs `!`.
  const EASE = 'var(--ease-ios-spring)'
  const leaving = { transition: `translate 300ms ${EASE}, opacity 150ms ${EASE} 90ms` }
  const arriving = { transition: `translate 300ms ${EASE}, opacity 200ms ${EASE}` }
  const slide = clsx('col-start-1 row-start-1 flex flex-row motion-reduce:transition-none!', connected ? 'gap-0.75' : 'gap-2')
  return (
    <div
      // Clip, not hidden, which code can still scroll. Room for the shadows. Docked, only the buttons take taps.
      className={clsx('grid overflow-clip rounded-full', pill ? 'p-2 -m-2' : 'p-4 -m-4 pointer-events-none [&_button,&_a]:pointer-events-auto')}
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
