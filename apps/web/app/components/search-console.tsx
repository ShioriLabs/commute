import { useDeferredValue, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Dialog, DialogBackdrop, DialogPanel } from '@headlessui/react'
import { useHotkey } from '@tanstack/react-hotkeys'
import { useNavigate } from 'react-router'
import { ArrowCircleRightIcon } from '@phosphor-icons/react'
import clsx from 'clsx'
import type { Searchable } from '@commute/schemas'
import { splitSponsor } from 'utils/labels'
import { readRecentRoutes, readRecents, recordRecent } from 'utils/recents'
import { readSavedStations } from 'utils/saved-stations'
import { useSearchables } from '~/hooks/use-searchables'
import { placeOf, requestPlace } from '~/lib/open-place'
import { sortMixedLinesForDisplay } from '~/utils/lines'
import { codeOf, consoleRows, moveActive, routeLine, type ConsoleMemory, type ConsoleRow } from './console-rows'
import type { PaneState } from './desktop-pane'
import LineRoundel from './line-roundel'
import { LINE_COLOR_FALLBACK } from './transit-geometry'

const ROUNDELS_SHOWN = 4
/** Twice the slide. */
const CLOSED_AFTER_MS = 400
/** Right-aligned, so roundels sit next to the names. Fits four and a count. */
const ROUNDEL_COLUMN = 'w-36 shrink-0 flex items-center justify-end gap-1'

/**
 * Ctrl+K, or ⌘K on a Mac: a console that drops over any page, like Quake's, drawn as a station sign.
 */
export default function SearchConsole() {
  // `openings` keys the body. Reopened while still leaving, it would keep the old text.
  const [{ open, openings }, setState] = useState({ open: false, openings: 0 })
  const close = () => setState(state => ({ ...state, open: false }))

  // Closed while sliding in, Headless UI can miss the end and block the page, off screen. A new key unmounts it.
  const [closings, setClosings] = useState(0)
  useEffect(() => {
    if (open) return
    const timer = setTimeout(() => setClosings(count => count + 1), CLOSED_AFTER_MS)
    return () => clearTimeout(timer)
  }, [open])

  useHotkey('Mod+K', () => {
    // Never stack on another dialog. This one can still be closing.
    if (document.querySelector('[role="dialog"][data-headlessui-state~="open"]:not([data-search-console])')) return
    // From the state, not `open`, which lags behind a quick second press.
    setState(state => state.open ? { ...state, open: false } : { open: true, openings: state.openings + 1 })
  })

  return (
    <Dialog key={closings} open={open} onClose={close} aria-label="Commute Console" data-search-console className="relative z-modal">
      {/* Takes clicks outside. Clear, so the page stays in view. */}
      <DialogBackdrop onClick={close} className="fixed inset-0" />
      <DialogPanel
        transition
        className="fixed inset-x-0 top-0 h-[40vh] min-h-72 flex flex-col bg-signage text-white rounded-b-2xl border-b border-white/15 shadow-2xl transition-transform duration-200 ease-ios-spring data-closed:-translate-y-full motion-reduce:transition-none"
      >
        <ConsoleBody key={openings} onClose={close} />
      </DialogPanel>
    </Dialog>
  )
}

/** Mounted on every opening, so it starts empty. */
function ConsoleBody({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const { searchables, isLoading } = useSearchables()
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  const [memory] = useState<ConsoleMemory>(() => ({ recents: readRecents(), saved: readSavedStations(), routes: readRecentRoutes() }))
  const rows = useMemo(() => consoleRows(searchables, deferredQuery, memory), [searchables, deferredQuery, memory])
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLUListElement>(null)
  const listId = useId()
  const optionId = (index: number) => `${listId}-${index}`
  const searching = deferredQuery.trim().length >= 2

  useEffect(() => {
    listRef.current?.children[active]?.scrollIntoView({ block: 'nearest' })
  }, [active, rows])

  const pick = (row: ConsoleRow) => {
    if (row.kind === 'route') {
      const pair = { from: row.from.data?.['station-id'] ?? '', to: row.to.data?.['station-id'] ?? '' }
      onClose()
      if (requestPlace({ kind: 'route', pair })) return
      void navigate('/search', { state: { pane: true, paneDepth: 1, route: pair } satisfies PaneState })
      return
    }
    const searchable = row.place
    const place = placeOf(searchable)
    if (place?.kind === 'station') recordRecent({ type: 'STATION', id: place.id })
    if (place?.kind === 'hub') recordRecent({ type: 'HUB', id: place.slug })
    onClose()
    if (place && requestPlace(place)) return
    void navigate(searchable.to)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      // Or the card underneath closes too.
      event.stopPropagation()
      onClose()
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      // The rows lag behind fast typing.
      const row = query === deferredQuery ? rows[active] : consoleRows(searchables, query, memory)[0]
      if (row) pick(row)
      return
    }
    const next = moveActive(event.key, active, rows.length)
    if (next === null) return
    event.preventDefault()
    setActive(next)
  }

  return (
    <>
      {/* Reversed: the best match sits on the prompt, and the scroll starts there. */}
      <ul
        ref={listRef}
        id={listId}
        role={rows.length > 0 ? 'listbox' : undefined}
        aria-label={rows.length > 0 ? 'Hasil' : undefined}
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain flex flex-col-reverse px-2 py-2"
      >
        {rows.map((row, index) => (
          <li
            key={row.kind === 'route' ? `${row.from.to}>${row.to.to}` : `${row.place.type}:${row.place.to}`}
            id={optionId(index)}
            role="option"
            aria-selected={index === active}
            onPointerMove={() => setActive(index)}
            onClick={() => pick(row)}
            className={clsx('shrink-0 px-2 py-0.5 rounded-lg flex flex-col cursor-pointer', index === active && 'bg-white/12')}
          >
            {row.kind === 'route'
              ? (
                  <>
                    <PlaceLine place={row.from} />
                    <PlaceLine place={row.to} arrow={routeLine(row.from, row.to)?.colorCode ?? LINE_COLOR_FALLBACK} />
                  </>
                )
              : <PlaceLine place={row.place} />}
          </li>
        ))}
      </ul>
      <p role="status" className={rows.length > 0 ? 'sr-only' : 'pl-43 pr-4 pb-2 text-sm text-white/70'}>
        {rows.length > 0
          ? `${rows.length} hasil`
          : isLoading
            ? 'Memuat...'
            : searching ? `Gak ada yang cocok sama "${deferredQuery.trim()}"` : 'Ketik nama stasiun, halte, lin, atau rute'}
      </p>
      <label className="shrink-0 h-12 px-4 flex items-center gap-3 border-t border-white/10">
        <span className={ROUNDEL_COLUMN}><Arrow color="var(--color-brand)" className="w-7 h-7 -mr-0.5" /></span>
        <input
          autoFocus
          type="text"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setActive(0)
          }}
          onKeyDown={onKeyDown}
          role="combobox"
          aria-label="Cari stasiun, halte, lin, atau rute"
          placeholder="manggarai ke blok m"
          aria-expanded={rows.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={rows[active] ? optionId(active) : undefined}
          autoComplete="off"
          spellCheck={false}
          className="flex-1 min-w-0 h-full bg-transparent text-lg font-bold placeholder:font-medium placeholder:text-white/60 caret-brand outline-none"
        />
      </label>
    </>
  )
}

const linesOf = (place: Searchable) => (place.type === 'LINE' ? [place.line] : sortMixedLinesForDisplay(place.lines))

/** White inside, like the roundels. The disc stays within the circle's edge. */
function Arrow({ color, className }: { color: string, className: string }) {
  return (
    <span aria-hidden className={clsx('relative shrink-0 flex before:absolute before:inset-1/5 before:rounded-full before:bg-white', className)}>
      <ArrowCircleRightIcon weight="fill" className="relative size-full" style={{ color }} />
    </span>
  )
}

/** Lines, name, code, operator. A destination gets the `arrow`, in the route's colour. No match highlight; it turned whole lists pink. */
function PlaceLine({ place, arrow }: { place: Searchable, arrow?: string }) {
  const lines = linesOf(place)
  const { name, sponsor } = splitSponsor(place.title)
  return (
    <span className="h-8 flex items-center gap-3 min-w-0">
      <span className={ROUNDEL_COLUMN}>
        {lines.slice(0, ROUNDELS_SHOWN).map(line => (
          <LineRoundel key={`${line.operator}:${line.lineCode}`} size="SM" code={line.lineCode} color={line.colorCode} operator={line.operator} />
        ))}
        {lines.length > ROUNDELS_SHOWN ? <span className="text-xs font-bold text-white/70">{`+${lines.length - ROUNDELS_SHOWN}`}</span> : null}
      </span>
      <span className="min-w-0 flex items-center gap-1.5">
        {arrow
          ? (
              <>
                <Arrow color={arrow} className="w-5 h-5" />
                <span className="sr-only">ke</span>
              </>
            )
          : null}
        <span className="font-bold truncate">
          {name}
          {sponsor ? <span className="ml-1.5 text-xs font-semibold text-white/70">{sponsor}</span> : null}
        </span>
      </span>
      {/* Halte codes mean nothing to riders. */}
      {place.type === 'STATION' && place.operator !== 'TJ' ? <span className="shrink-0 px-1.5 rounded-sm bg-white/10 font-roundel text-sm text-white/80">{codeOf(place)}</span> : null}
      {place.subtitle ? <span className="shrink-0 text-sm text-white/70">{place.subtitle}</span> : null}
    </span>
  )
}
