import type { PickableStation } from './pickable-station'
import { OPERATORS } from '@commute/constants'
import clsx from 'clsx'
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { Dialog, DialogBackdrop, DialogPanel } from '@headlessui/react'
import { MagnifyingGlassIcon, XIcon } from '@phosphor-icons/react'
import { haptic } from 'utils/haptics'
import { type StaggerOptions, staggerDelay } from 'utils/stagger'
import {
  quickPickStations,
  rankStations,
  readRecentPicks,
  recordRecentPick
} from './station-ranking'
import HighlightMatch from '~/components/highlight-match'
import LineRoundel from '~/components/line-roundel'
import { useDialogKey } from '~/hooks/dialog-key'
import { useIsEmbed } from '~/hooks/use-is-embed'

/** Rows to mount first. The rest follow after the stagger. */
const INITIAL_ROWS = 20

/** Stagger every first row, or a gap shows. */
const PICKER_STAGGER: StaggerOptions = { step: 10, maxIndex: INITIAL_ROWS - 1 }

const StationRow = memo(function StationRow({ station, index, selected, query, onSelect }: {
  station: PickableStation
  index: number
  selected: boolean
  /** For highlighting. Must match the list's query. */
  query?: string
  onSelect: (station: PickableStation) => void
}) {
  return (
    <li
      // The rest mount plain and skip offscreen paint.
      className={index < INITIAL_ROWS ? 'search-result-enter' : '[content-visibility:auto] [contain-intrinsic-size:auto_56px]'}
      style={index < INITIAL_ROWS ? { animationDelay: staggerDelay(index, PICKER_STAGGER) } : undefined}
    >
      <button
        type="button"
        onClick={() => onSelect(station)}
        aria-current={selected || undefined}
        className={clsx(
          'px-4 py-2.5 flex items-center gap-3 w-full text-left cursor-pointer transition-colors duration-150',
          selected ? 'bg-rose-50' : 'hover:bg-rose-50/60'
        )}
      >
        <span className="flex flex-col flex-1 min-w-0">
          <span className={clsx('text-sm font-bold truncate', selected && 'text-pink-700')}>
            <HighlightMatch text={station.name} query={query} />
          </span>
          <span className="text-xs text-slate-600 truncate">{ OPERATORS[station.operator]?.name ?? station.operator }</span>
        </span>
        {station.sortedLines?.length
          ? (
              <ul className="flex flex-row gap-0.5 shrink-0">
                {station.sortedLines.map(line => (
                  <li key={line.lineCode} className="flex">
                    <LineRoundel size="SM" code={line.lineCode} color={line.colorCode} operator={station.operator} />
                    <span className="sr-only">{line.name}</span>
                  </li>
                ))}
              </ul>
            )
          : null}
        {selected && <span className="sr-only">Stasiun terpilih</span>}
      </button>
    </li>
  )
})

export default function StationPickerDialog({ open, title, stations, selectedId, onClose, onSelect }: {
  open: boolean
  title: string
  stations: PickableStation[]
  /** Shown tinted. */
  selectedId?: string | null
  onClose: () => void
  onSelect: (station: PickableStation) => void
}) {
  const [query, setQuery] = useState('')
  const dialogKey = useDialogKey(open, 600)
  // Search on a deferred query, so typing stays fast.
  const deferredQuery = useDeferredValue(query)
  const [recentIds, setRecentIds] = useState<string[]>([])
  // Mount the list after the slide, or frames drop.
  const [ready, setReady] = useState(false)
  const [renderAll, setRenderAll] = useState(false)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const isEmbed = useIsEmbed()

  useEffect(() => {
    if (!open) {
      setReady(false)
      setRenderAll(false)
      return
    }
    // Reset on opening, not on select, which would change the list as it leaves.
    setQuery('')
    // Read on every open; the rail writes it too.
    setRecentIds(readRecentPicks())
    /** Nearly home well before 300ms. */
    const readyTimer = setTimeout(() => setReady(true), 180)
    /** Focus after the slide; the keyboard resizes the viewport. */
    const focusTimer = setTimeout(() => searchInputRef.current?.focus(), 350)
    /** The stagger ends at about 620ms. */
    const renderAllTimer = setTimeout(() => setRenderAll(true), 650)
    return () => {
      clearTimeout(readyTimer)
      clearTimeout(focusTimer)
      clearTimeout(renderAllTimer)
    }
  }, [open])

  const shownStations = useMemo(
    () => rankStations(stations, deferredQuery),
    [deferredQuery, stations]
  )

  const quickPicks = useMemo(
    () => quickPickStations(stations, recentIds),
    [recentIds, stations]
  )

  /** Must be stable, or rows re-render while typing. */
  const handleSelect = useCallback((station: PickableStation) => {
    haptic()
    setRecentIds(current => recordRecentPick(station.id, current))
    onSelect(station)
    onClose()
  }, [onSelect, onClose])

  return (
    <Dialog key={dialogKey} open={open} onClose={onClose} className="relative z-modal">
      {/* Dark, to set the sheet apart from the page behind. */}
      <DialogBackdrop transition className="fixed inset-0 bg-slate-950/25 duration-300 ease-out data-closed:opacity-0" />
      <div className="fixed inset-0 flex w-screen items-end">
        <DialogPanel
          transition
          // For dvh vs vh, see fare.tsx and use-is-embed.ts.
          className={clsx(
            'bg-ground w-screen overflow-y-auto [scrollbar-gutter:stable] rounded-t-3xl will-change-transform transition duration-300 ease-ios-spring data-closed:translate-y-full',
            isEmbed ? 'h-[calc(100vh-0.75rem)]' : 'h-[calc(100dvh-0.75rem)]'
          )}
        >
          <div className="sticky top-0 z-[1] max-w-3xl mx-auto bg-ground rounded-t-3xl px-4 pb-3">
            <div className="flex justify-center pt-2" aria-hidden><span className="w-10 h-1 rounded-full bg-slate-300" /></div>
            <div className="px-2 pt-3 pb-4 flex gap-3 items-center justify-between">
              <h1 className="font-bold text-xl">{ title }</h1>
              <button
                onClick={onClose}
                aria-label="Tutup pemilihan stasiun"
                className="rounded-full flex items-center justify-center w-8 h-8 bg-stone-100 text-slate-600 cursor-pointer"
              >
                <XIcon weight="bold" className="w-4 h-4" />
              </button>
            </div>
            <div className="relative">
              <MagnifyingGlassIcon weight="bold" className="w-5 h-5 absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
              <input
                ref={searchInputRef}
                className="w-full pl-11 pr-4 py-3 rounded-full bg-stone-100 focus:outline-2 focus:outline-brand/60"
                type="text"
                placeholder="Cari nama atau kode stasiun"
                value={query}
                onChange={e => setQuery(e.target.value)}
                aria-label="Cari stasiun berdasarkan nama atau kode"
              />
            </div>
          </div>
          {ready && query.length < 2 && quickPicks.length > 0
            ? (
                <div className="max-w-3xl mx-auto pb-3">
                  <span className="block px-5 text-sm font-semibold text-slate-600">Sering dipilih</span>
                  <div className="px-4 pt-2 flex gap-2 overflow-x-auto no-scrollbar">
                    {quickPicks.map(station => (
                      <button
                        key={station.id}
                        type="button"
                        onClick={() => handleSelect(station)}
                        className="shrink-0 rounded-full bg-stone-100 pl-1.5 pr-3 py-1.5 flex items-center gap-2 text-sm font-bold cursor-pointer"
                      >
                        {station.sortedLines?.length
                          ? (
                              <span className="flex gap-0.5">
                                {station.sortedLines.map(line => (
                                  <LineRoundel key={line.lineCode} size="SM" code={line.lineCode} color={line.colorCode} operator={station.operator} />
                                ))}
                              </span>
                            )
                          : null}
                        { station.name }
                      </button>
                    ))}
                  </div>
                </div>
              )
            : null}
          <ul className="mx-4 mb-8 max-w-3xl md:mx-auto rounded-xl bg-stone-100 divide-y-2 divide-gap overflow-hidden">
            {(ready ? (renderAll ? shownStations : shownStations.slice(0, INITIAL_ROWS)) : []).map((station, index) => (
              <StationRow
                key={station.id}
                station={station}
                index={index}
                selected={station.id === selectedId}
                // Deferred, or every row re-renders per keystroke.
                query={deferredQuery.length >= 2 ? deferredQuery : undefined}
                onSelect={handleSelect}
              />
            ))}
            {ready && shownStations.length === 0
              ? <li className="px-4 py-10 text-center text-sm text-slate-600">Stasiun tidak ditemukan</li>
              : null}
          </ul>
        </DialogPanel>
      </div>
    </Dialog>
  )
}
