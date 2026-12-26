import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { MagnifyingGlassIcon, NavigationArrowIcon } from '@phosphor-icons/react'
import clsx from 'clsx'
import { useReducedMotion } from '~/hooks/reduced-motion'
import StationSearchList from './fare-sheet/station-search-list'
import type { PickableStation } from './fare-sheet/pickable-station'
import MapSearchSuggestions, { MapSearchResults } from './map-search-suggestions'
import SearchHotkeyHint from './search-hotkey-hint'
import { IS_LITE } from '~/lib/build-mode'
import { recordRecent } from 'utils/recents'

interface MapRailPillProps {
  /** Open a station picked from the bar. */
  onSearchStation: (stationId: string) => void
  /** Lifts the rail over an open card while searching. */
  onSearchingChange?: (searching: boolean) => void
  /** Opens the OTW card, which grows from the bar. */
  onOtw: (bar: HTMLElement) => void
  /** Keep the space; the card's morph stands in. */
  barHidden?: boolean
  /** For the list when nothing is saved or recent. */
  stations: PickableStation[]
}

/** Part of RAIL_PILL_RESERVED_PX (12 + 52 + 12). */
const PILL_HEIGHT_PX = 52
/** Between the bar and OTW. The bar takes the rest. */
const OTW_ROW_GAP_PX = 8
/** Centres the icon in the 52px square. */
const OTW_ICON = 20
const OTW_PAD_L = (PILL_HEIGHT_PX - OTW_ICON) / 2
const OTW_GAP = 8
const OTW_PAD_R = 20

/** Opaque with the list open, so names stay readable. */
const SURFACE_CLASS = 'rounded-2xl bg-ground/90 backdrop-blur shadow-lg'
const SEARCH_SURFACE_CLASS = 'rounded-2xl bg-ground shadow-lg'

/** Desktop: a search bar with OTW beside it. */
export default function MapRailPill({ onSearchStation, onSearchingChange, onOtw, barHidden = false, stations }: MapRailPillProps) {
  const reduced = useReducedMotion()
  const [stationQuery, setStationQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const rowRef = useRef<HTMLDivElement>(null)
  const barRef = useRef<HTMLDivElement>(null)

  // For animating between exact widths.
  const labelRef = useRef<HTMLSpanElement>(null)
  const [labelWidth, setLabelWidth] = useState(0)
  const otwIdleWidth = labelWidth ? OTW_PAD_L + OTW_ICON + OTW_GAP + labelWidth + OTW_PAD_R : PILL_HEIGHT_PX
  useLayoutEffect(() => {
    const label = labelRef.current
    if (!label) return
    const measure = () => setLabelWidth(label.getBoundingClientRect().width)
    measure()
    void document.fonts?.ready.then(measure)
  }, [])

  // Mount first and open a frame later; unmount once closed.
  const [searchMounted, setSearchMounted] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  useEffect(() => {
    if (searching) {
      setSearchMounted(true)
      return
    }
    setSearchOpen(false)
    if (reduced) setSearchMounted(false)
  }, [searching, reduced])
  useEffect(() => {
    onSearchingChange?.(searchMounted)
  }, [searchMounted, onSearchingChange])
  const searchBodyRef = useRef<HTMLDivElement>(null)
  const [searchBodyHeight, setSearchBodyHeight] = useState(0)
  useLayoutEffect(() => {
    const el = searchBodyRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const measure = () => setSearchBodyHeight(el.getBoundingClientRect().height)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [searchMounted])
  // Open once the list has a height.
  const measuredOpen = searching && searchMounted && searchBodyHeight > 0
  useEffect(() => {
    if (!measuredOpen || searchOpen) return
    // Apply the closed position first, or it doesn't animate.
    searchBodyRef.current?.getBoundingClientRect()
    let inner = 0
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setSearchOpen(true))
    })
    return () => {
      cancelAnimationFrame(outer)
      cancelAnimationFrame(inner)
    }
  }, [measuredOpen, searchOpen])
  // Keep the query until the list has closed.
  useEffect(() => {
    if (!searchMounted) setStationQuery('')
  }, [searchMounted])
  const stopSearching = () => setSearching(false)

  const pick = (stationId: string) => {
    stopSearching()
    ;(document.activeElement as HTMLElement | null)?.blur()
    recordRecent({ type: 'STATION', id: stationId })
    onSearchStation(stationId)
  }

  return (
    <div ref={rowRef} className="w-full flex items-start">
      <div
        ref={barRef}
        className={clsx('shrink-0 overflow-hidden', !reduced && 'transition-[width] duration-200 ease-ios-spring', searchMounted ? SEARCH_SURFACE_CLASS : SURFACE_CLASS, barHidden && 'invisible')}
        style={{ width: searching ? '100%' : `calc(100% - ${otwIdleWidth + OTW_ROW_GAP_PX}px)` }}
      >
        <div style={{ height: PILL_HEIGHT_PX }} className="relative flex items-center gap-3 px-4">
          <span className="w-8 h-8 -ml-1.5 shrink-0 grid place-items-center">
            <MagnifyingGlassIcon weight="bold" aria-hidden className="w-5 h-5 text-slate-500" />
          </span>
          <input
            type="search"
            value={stationQuery}
            onChange={e => setStationQuery(e.target.value)}
            onFocus={() => setSearching(true)}
            onBlur={(e) => {
              // Focus moving into the list keeps it open.
              if (!rowRef.current?.contains(e.relatedTarget as Node | null)) stopSearching()
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                stopSearching()
                e.currentTarget.blur()
              }
            }}
            placeholder="Cari stasiun"
            aria-label="Cari stasiun di peta"
            className="flex-1 min-w-0 h-full bg-transparent font-bold text-base text-slate-800 placeholder:text-slate-800 focus:placeholder:text-slate-500 outline-none"
          />
          {/* Over the input, so a click on it lands there. */}
          {searching || IS_LITE ? null : <SearchHotkeyHint className="absolute right-4 top-1/2 -translate-y-1/2 bg-stone-100 text-slate-600" />}
        </div>

        {/* The clip has the height; the list slides inside. */}
        {searchMounted
          ? (
              <div
                className={clsx('overflow-hidden', !reduced && 'transition-[height] duration-200 ease-ios-spring')}
                style={{ height: searchOpen ? searchBodyHeight : 0 }}
                onTransitionEnd={(e) => {
                  if (e.target === e.currentTarget && !searchOpen) setSearchMounted(false)
                }}
              >
                <div
                  ref={searchBodyRef}
                  className={clsx(!reduced && 'transition-transform duration-200 ease-ios-spring will-change-transform')}
                  style={{ transform: searchOpen || reduced ? 'translateY(0)' : `translateY(-${searchBodyHeight}px)` }}
                >
                  <div className="border-t border-slate-100">
                    {/* Saved and recent under two letters, then results. */}
                    {stationQuery.trim().length < 2
                      ? (
                          <MapSearchSuggestions
                            onSelect={pick}
                            fallback={<StationSearchList field="from" stations={stations} query={stationQuery} current={null} onSelect={station => pick(station.id)} />}
                          />
                        )
                      : <MapSearchResults query={stationQuery} onSelect={pick} />}
                  </div>
                </div>
              </div>
            )
          : null}
      </div>

      {/* Shrinks to its icon while the bar grows. Animates only the width. */}
      <button
        type="button"
        onClick={() => {
          stopSearching()
          if (barRef.current) onOtw(barRef.current)
        }}
        aria-label="OTW: cek rute dan tarif"
        style={{ height: PILL_HEIGHT_PX, width: searching ? PILL_HEIGHT_PX : otwIdleWidth, marginLeft: OTW_ROW_GAP_PX }}
        className={clsx(
          'shrink-0 relative overflow-hidden rounded-2xl shadow-lg bg-brand text-white font-bold cursor-pointer whitespace-nowrap',
          'transition-[width,transform] duration-200 ease-ios-spring active:scale-[0.97]'
        )}
      >
        <NavigationArrowIcon weight="bold" mirrored aria-hidden className="absolute top-1/2 -translate-y-1/2 w-5 h-5" style={{ left: OTW_PAD_L }} />
        <span
          ref={labelRef}
          aria-hidden
          className={clsx('absolute top-1/2 -translate-y-1/2 transition-opacity ease-linear', searching ? 'opacity-0 duration-[90ms]' : 'opacity-100 duration-150 delay-75')}
          style={{ left: OTW_PAD_L + OTW_ICON + OTW_GAP }}
        >
          OTW
        </span>
      </button>
    </div>
  )
}
