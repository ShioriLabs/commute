import { useDeferredValue, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Dialog, DialogBackdrop, DialogPanel } from '@headlessui/react'
import { useHotkey } from '@tanstack/react-hotkeys'
import { useNavigate } from 'react-router'
import clsx from 'clsx'
import type { Searchable } from '@commute/schemas'
import { recordRecent, readRecents } from 'utils/recents'
import { readSavedStations } from 'utils/saved-stations'
import { useSearchables } from '~/hooks/use-searchables'
import { placeOf, requestPlace } from '~/lib/open-place'
import { sortMixedLinesForDisplay } from '~/utils/lines'
import { codeOf, consoleRows, moveActive } from './console-rows'
import HighlightMatch from './highlight-match'
import LineRoundel from './line-roundel'

const ROUNDELS_SHOWN = 8

/**
 * Ctrl+K, or ⌘K on a Mac: a console that drops over any page, like Doom's. Loaded on its own, on
 * desktop only, to keep the library out of the first load.
 */
export default function SearchConsole() {
  // `openings` keys the body. Reopened while still leaving, it would keep the old text.
  const [{ open, openings }, setState] = useState({ open: false, openings: 0 })
  const close = () => setState(state => ({ ...state, open: false }))
  useHotkey('Mod+K', () => {
    // Never stack on another dialog. This one can still be closing.
    if (document.querySelector('[role="dialog"][data-headlessui-state~="open"]:not([data-search-console])')) return
    // From the state, not `open`, which lags behind a quick second press.
    setState(state => state.open ? { ...state, open: false } : { open: true, openings: state.openings + 1 })
  })

  return (
    <Dialog open={open} onClose={close} aria-label="Konsol pencarian" data-search-console className="relative z-modal">
      {/* Takes clicks outside. Clear, so the page stays in view. */}
      <DialogBackdrop onClick={close} className="fixed inset-0" />
      <DialogPanel
        transition
        className="fixed inset-x-0 top-0 h-[45vh] min-h-72 flex flex-col bg-ink/97 text-white border-b-2 border-brand shadow-2xl transition-transform duration-200 ease-ios-spring data-closed:-translate-y-full motion-reduce:transition-none"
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
  const [{ recents, saved }] = useState(() => ({ recents: readRecents(), saved: readSavedStations() }))
  const rows = useMemo(() => consoleRows(searchables, deferredQuery, recents, saved), [searchables, deferredQuery, recents, saved])
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLUListElement>(null)
  const listId = useId()
  const optionId = (index: number) => `${listId}-${index}`
  const searching = deferredQuery.trim().length >= 2

  useEffect(() => {
    listRef.current?.children[active]?.scrollIntoView({ block: 'nearest' })
  }, [active, rows])

  const pick = (searchable: Searchable) => {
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
      const row = query === deferredQuery ? rows[active] : consoleRows(searchables, query, recents, saved)[0]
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
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain flex flex-col-reverse py-2"
      >
        {rows.map((row, index) => {
          const lines = row.type === 'LINE' ? [row.line] : sortMixedLinesForDisplay(row.lines)
          return (
            <li
              key={`${row.type}:${row.to}`}
              id={optionId(index)}
              role="option"
              aria-selected={index === active}
              onPointerMove={() => setActive(index)}
              onClick={() => pick(row)}
              className={clsx('shrink-0 h-9 px-6 flex items-center gap-3 cursor-pointer', index === active && 'bg-white/15')}
            >
              <span aria-hidden className={clsx('w-3 font-mono font-bold text-brand', index !== active && 'invisible')}>&gt;</span>
              <span className="font-bold truncate"><HighlightMatch text={row.title} query={searching ? deferredQuery.trim() : undefined} /></span>
              {/* Halte codes mean nothing to riders. */}
              {row.type === 'STATION' && row.operator !== 'TJ' ? <span className="shrink-0 font-mono text-sm font-bold text-white/70">{codeOf(row)}</span> : null}
              {row.subtitle ? <span className="shrink-0 text-sm text-white/70">{row.subtitle}</span> : null}
              <span className="ml-auto shrink-0 flex items-center gap-1">
                {lines.slice(0, ROUNDELS_SHOWN).map(line => (
                  <LineRoundel key={`${line.operator}:${line.lineCode}`} size="SM" code={line.lineCode} color={line.colorCode} operator={line.operator} />
                ))}
                {lines.length > ROUNDELS_SHOWN ? <span className="text-xs font-bold text-white/70">{`+${lines.length - ROUNDELS_SHOWN}`}</span> : null}
              </span>
            </li>
          )
        })}
      </ul>
      <p role="status" className={rows.length > 0 ? 'sr-only' : 'px-6 pb-2 text-sm text-white/70'}>
        {rows.length > 0
          ? `${rows.length} hasil`
          : isLoading
            ? 'Memuat...'
            : searching ? `Gak ada yang cocok sama "${deferredQuery.trim()}"` : 'Ketik nama stasiun, halte, atau lin'}
      </p>
      <label className="shrink-0 h-12 px-6 flex items-center gap-3 border-t border-white/15">
        <span aria-hidden className="w-3 font-mono font-bold text-brand">]</span>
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
          aria-label="Cari stasiun, halte, atau lin"
          aria-expanded={rows.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={rows[active] ? optionId(active) : undefined}
          autoComplete="off"
          spellCheck={false}
          className="flex-1 min-w-0 h-full bg-transparent font-mono font-bold caret-brand outline-none"
        />
      </label>
    </>
  )
}
