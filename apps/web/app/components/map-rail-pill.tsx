import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { MagnifyingGlassIcon, NavigationArrowIcon } from '@phosphor-icons/react'
import clsx from 'clsx'
import { useReducedMotion } from '~/hooks/reduced-motion'
import StationSearchList from './fare-sheet/station-search-list'
import type { PickableStation } from './fare-sheet/pickable-station'
import MapSearchSuggestions, { MapSearchResults } from './map-search-suggestions'
import { recordRecent } from 'utils/recents'

interface MapRailPillProps {
  // A station picked from the bar: opens it on the map, the same as tapping its marker.
  onSearchStation: (stationId: string) => void
  // The dropdown's on-screen life, so the map can lift the rail over an open card.
  onSearchingChange?: (searching: boolean) => void
  // The OTW pill: opens the map's OTW card, which grows out of the bar it is handed.
  onOtw: (bar: HTMLElement) => void
  // The bar's place is held but nothing drawn: the OTW card's box morph stands in for it.
  barHidden?: boolean
  // The searchable set, for the list shown when there is nothing saved or recent.
  stations: PickableStation[]
}

// The bar's height. With the rail's 12px margins it makes up RAIL_PILL_RESERVED_PX (12 + 52 + 12 = 76).
const PILL_HEIGHT_PX = 52
// Between the bar and OTW. The bar fills the rest of the 432px column, and all of it when focused.
const OTW_ROW_GAP_PX = 8
// The OTW pill's insides: the icon's left inset centres it in the 52px square.
const OTW_ICON = 20
const OTW_PAD_L = (PILL_HEIGHT_PX - OTW_ICON) / 2
const OTW_GAP = 8
const OTW_PAD_R = 20

// Glass at rest; opaque with the list out, where the artwork behind would fight the names.
const SURFACE_CLASS = 'rounded-2xl bg-ground/90 backdrop-blur shadow-lg'
const SEARCH_SURFACE_CLASS = 'rounded-2xl bg-ground shadow-lg'

/*
 * The desktop map's top-left row: a station search bar and the OTW pill beside it.
 * Desktop only; phones have the corner button and the route chip.
 */
export default function MapRailPill({ onSearchStation, onSearchingChange, onOtw, barHidden = false, stations }: MapRailPillProps) {
  const reduced = useReducedMotion()
  const [stationQuery, setStationQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const rowRef = useRef<HTMLDivElement>(null)
  const barRef = useRef<HTMLDivElement>(null)

  // The OTW label's own width, so the pill animates between exact numbers.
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

  /*
   * The dropdown's two phases: mounted (the list exists) and open (the clip is
   * out). Opening mounts first and opens a frame later so there is a closed
   * state to animate from; closing shuts the clip and unmounts on its
   * transitionend (at once under reduced motion, where none fires).
   */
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
  // Opens once the list has a height, so the slide starts from its own top edge.
  const measuredOpen = searching && searchMounted && searchBodyHeight > 0
  useEffect(() => {
    if (!measuredOpen || searchOpen) return
    // Commit the closed offset first: on a first mount the height can land in the same frame.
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
  // Cleared once the list has closed, so it doesn't swap results for suggestions mid-collapse.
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
        <div style={{ height: PILL_HEIGHT_PX }} className="flex items-center gap-3 px-4">
          <span className="w-8 h-8 -ml-1.5 shrink-0 grid place-items-center">
            <MagnifyingGlassIcon weight="bold" aria-hidden className="w-5 h-5 text-slate-500" />
          </span>
          <input
            type="search"
            value={stationQuery}
            onChange={e => setStationQuery(e.target.value)}
            onFocus={() => setSearching(true)}
            onBlur={(e) => {
              // Picking a row moves focus into the list; anything else closes it.
              if (!rowRef.current?.contains(e.relatedTarget as Node | null)) stopSearching()
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                stopSearching()
                e.currentTarget.blur()
              }
            }}
            placeholder="Cari stasiun"
            aria-label="Cari stasiun di peta"
            className="flex-1 min-w-0 h-full bg-transparent font-bold text-base text-slate-800 placeholder:text-slate-800 focus:placeholder:text-slate-500 outline-none"
          />
        </div>

        {/* The clip carries the measured height and the list slides down inside it; it stays mounted until the clip has shut. */}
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
                    {/* Under two letters: Temukan's saved and recent stations; then its ranked matches. */}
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

      {/* Shrinks to its icon while the bar grows into the room. One property animates: the width, between exact numbers. */}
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
