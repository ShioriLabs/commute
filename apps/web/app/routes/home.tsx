import { useMapMorphHomeReturn, useMapMorphLeaving } from '~/components/map-morph'
import { useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import type { CompactLineGroupedTimetable, HeadwayRow, Station } from '@commute/schemas'
import type { StandardResponse } from '@schema/response'
import LineCard from '~/components/line-card'
import { deprioritizeLines } from '~/utils/lines'
import FrequencyList from '~/components/frequency-card'
import useSWR from 'swr'
import { fetcher } from 'utils/fetcher'
import { serviceDayOf } from 'utils/service-day'
import { useNextDayTimetable } from '~/hooks/use-next-day-timetable'
import SearchStationsButton from '~/components/nav-buttons/search-stations'
import { CaretLeftIcon, CaretRightIcon, DownloadSimpleIcon, GearSixIcon, InfoIcon, MagnifyingGlassIcon, WarningIcon } from '@phosphor-icons/react'
import { Link, useLocation, useOutlet } from 'react-router'
import SettingsButton from '~/components/nav-buttons/settings'
import MapButton from '~/components/nav-buttons/map'
import { isSheetEntry } from '~/components/nav-buttons/sheet-entry'
import { useNetworkStatus } from '~/hooks/network'
import { useInstall } from '~/contexts/installable'
import { CARD_STAGGER, NAV_STAGGER, staggerDelay } from 'utils/stagger'
import clsx from 'clsx'
import SavedRouteCard from '~/components/saved-route-card'
import { entryKey, isSavedRoute, readSavedEntries, type SavedEntry } from 'utils/saved-stations'
import { HOME_PAGE_DESCRIPTION, HOME_PAGE_TITLE } from '~/lib/page-titles'
import { splitSponsor } from 'utils/labels'
import Masonry from '~/components/masonry'
import RailCard from '~/components/nav-buttons/rail-card'
import SettingsList from '~/components/settings-sheet/settings-list'
import { SettingsListContext } from '~/components/settings-sheet/settings-item'
import { DesktopPaneProvider, DesktopPaneView, paneStateOf, prefetchPanePages, usePane } from '~/components/desktop-pane'
import { prefetchSearchables } from '~/hooks/use-searchables'
import { TemukanPanel } from '~/components/search-sheet/search-content'
import CommuteLogotype from 'public/img/logotype.svg'
import { useIsDesktop } from '~/hooks/is-desktop'

const swrConfig = {
  dedupingInterval: import.meta.env.DEV ? 0 : 60 * 60 * 1000,
  focusThrottleInterval: import.meta.env.DEV ? 0 : 60 * 60 * 1000,
  revalidateOnFocus: true,
  shouldRetryOnError: false
}

export function meta() {
  return [
    { title: HOME_PAGE_TITLE },
    { name: 'description', content: HOME_PAGE_DESCRIPTION }
  ]
}

// Ceiling on placeholder blocks while a timetable loads. Interchanges like
// Manggarai serve enough lines that one block each would fill several screens,
// and a skeleton taller than the content it stands in for shoves the page the
// other way when it resolves.
const MAX_SKELETON_LINES = 3

// `railSide`: where the rail sits, so the hint points at it (below on phone, left on desktop).
function EmptyState({ mode = 'NO_SAVED', railSide = 'bawah' }: { mode: 'NO_SAVED' | 'OFFLINE', railSide?: 'bawah' | 'kiri' }) {
  return (
    <div className="home-enter w-full h-screen flex items-center justify-center flex-col px-8 pb-40 text-center" aria-live="polite">
      <picture>
        <source srcSet="/img/station.webp" type="image/webp" />
        <img src="/img/station.png" alt="Gambar peron stasiun dengan jembatan di atasnya" className="w-36 h-36 aspect-square object-contain" fetchPriority="high" />
      </picture>
      {mode === 'NO_SAVED' && (
        <>
          <h1 className="mt-4 text-xl font-bold leading-tight">Belum Ada Stasiun atau Rute Disimpan</h1>
          <p className="mt-2 text-sm text-slate-600">
            Klik tombol
            {' '}
            <b>Mau ke mana?</b>
            {` di ${railSide} untuk cari jadwal, cek tarif & simpan stasiun atau rute!`}
          </p>
        </>
      )}

      {mode === 'OFFLINE' && (
        <>
          <span className="mt-4 text-xl font-bold leading-tight">Jaringan Tidak Tersedia</span>
          <p className="mt-2 text-sm text-slate-600">
            Silakan coba lagi beberapa saat lagi saat jaringan Anda tersambung
          </p>
        </>
      )}
    </div>
  )
}

// The entrance lives on the outer <li>, above the loading fork on purpose: the
// skeleton and the loaded card are different subtrees, so animating whichever
// one happens to render would fire on the skeleton — and SWR's cache resolves a
// warm revisit synchronously, meaning it would animate on some visits and not
// others. Mounting one <li> for the card's whole life makes the entrance fire
// exactly once, whatever is inside it.
function StationCard({ stationId, index = 0 }: { stationId: string, index?: number }) {
  const [operator, code] = stationId.split(/-/g)
  const station = useSWR<StandardResponse<Station>>(new URL(`/stations/${operator}/${code}`, import.meta.env.VITE_API_BASE_URL).href, fetcher, swrConfig)
  // The service day, not the calendar one; see station-content's timetableUrl.
  const day = serviceDayOf(new Date(), operator)
  // TransJakarta publishes no timetable, only headways, as on the station page:
  // asking a TJ halte for a timetable could only 404.
  const usesHeadway = operator === 'TJ'
  const timetable = useSWR<StandardResponse<CompactLineGroupedTimetable>>(usesHeadway ? null : new URL(`/stations/${operator}/${code}/timetable/grouped?compact=1&day=${day}`, import.meta.env.VITE_API_BASE_URL).href, fetcher, swrConfig)
  const headway = useSWR<StandardResponse<HeadwayRow[]>>(usesHeadway ? new URL(`/stations/${operator}/${code}/headway?day=${day}`, import.meta.env.VITE_API_BASE_URL).href : null, fetcher, swrConfig)
  const board = usesHeadway ? headway : timetable
  const frequencies = headway.data?.data ?? []
  const timetableData = timetable.data?.data
  const nextDayLine = useNextDayTimetable(operator, code)
  const networkStatus = useNetworkStatus()

  // Every branch below is wrapped by the single <li> at the end of this
  // component. Horizontal padding stays on the branches, not the wrapper: the
  // loaded card's children already inset themselves with `mx-4`, so hoisting a
  // `px-4` would double the gutter on that branch only.
  const content = (() => {
    if (station.isLoading) {
      // The fade and the pulse have to sit on separate elements: `animation` is
      // a single property, so putting both classes on one node means the later
      // rule wins and the skeleton silently stops pulsing.
      return (
        <article className="content-fade px-4">
          <div className="animate-pulse">
            <div className="h-6 w-64 mt-4 mx-4 bg-slate-200 rounded" />
            <div className="mt-4 w-full h-[320px] bg-slate-200 rounded-xl" />
          </div>
        </article>
      )
    }

    if (station.data?.data) {
      const { name, sponsor } = splitSponsor(station.data.data.name)
      return (
        <article className="content-fade">
          <h1 className="sticky top-0 z-10 px-4 pt-5 pb-3 bg-rose-50/20 backdrop-blur-2xl lg:relative lg:backdrop-blur-none lg:bg-transparent">
            <Link to={`/stations/${station.data.data.operator}/${station.data.data.code}`} className="group px-4 flex items-center gap-3">
              <span className="sr-only">{usesHeadway ? 'Halte ' : 'Stasiun '}</span>
              <span className="min-w-0 flex flex-col">
                <span className="font-bold text-xl leading-6 truncate">{name}</span>
                {sponsor && <span className="text-xs font-semibold text-slate-600 truncate">{sponsor}</span>}
              </span>
              <CaretRightIcon weight="bold" className="ml-auto w-4 h-4 shrink-0 text-slate-500 transition-transform duration-200 group-hover:translate-x-1" />
            </Link>
          </h1>
          { board.isLoading
            ? (
                // One placeholder per line the station serves, rather than a
                // single fixed block. /stations resolves before the timetable
                // and carries `lines`, so the skeleton can be roughly the shape
                // of what replaces it — a flat 320px was ~536px short on
                // Manggarai, and that gap is what made the swap feel like a
                // shove rather than a load.
                //
                // It stays an estimate: a line with no departures is dropped
                // from the timetable, and real cards run 203-638px depending on
                // direction groups. Close beats exact here — the crossfade
                // absorbs what's left.
                <div className="content-fade">
                  <div className="flex flex-col gap-4 mx-4 animate-pulse">
                    {/* A headway row is one short line, not a departure card. */}
                    {station.data.data.lines.slice(0, MAX_SKELETON_LINES).map(lineKey => (
                      <div key={lineKey} className={clsx('bg-slate-200 rounded-xl', usesHeadway ? 'h-16' : 'h-60')} />
                    ))}
                  </div>
                </div>
              )
            : usesHeadway && frequencies.length > 0
              ? (
                  <div className="content-fade mx-4">
                    <FrequencyList rows={frequencies} />
                  </div>
                )
              : timetableData?.length
                ? (
                  // Fades in over the skeleton it replaces. The per-line
                  // placeholders above get the height close, so this only has
                  // to soften the remaining difference.
                    <ul className="content-fade flex flex-col gap-4 mx-4">
                      {deprioritizeLines(timetableData, line => line.line, operator, code).map(line => (
                        <LineCard key={line.line} line={line} nextDayLine={nextDayLine(line)} compact stationCode={station.data?.data?.code} />
                      ))}
                    </ul>
                  )
                : (
                    <div className="mx-4 p-4 bg-rose-50 rounded-xl flex flex-col gap-2 items-start">
                      <span className="text-slate-700 font-semibold">
                        {board.error ? 'Gagal memuat jadwal' : 'Jadwal tidak tersedia'}
                      </span>
                      <button
                        type="button"
                        onClick={() => { void board.mutate() }}
                        className="bg-brand text-white font-bold px-4 py-2 rounded-lg cursor-pointer text-sm"
                      >
                        Coba Lagi
                      </button>
                    </div>
                  )}
        </article>
      )
    }

    // The station itself failed to load (offline or fetch error). Render a
    // compact, retry-able card — NOT the full-screen "no saved stations" empty
    // state, which is the wrong message here (this IS a saved station) and would
    // break the list layout.
    return (
      <div className="px-4">
        <article className="mx-4 mt-4 p-4 bg-rose-50 rounded-xl flex flex-col gap-3 items-start">
          <span className="font-semibold text-slate-700">
            {networkStatus === 'OFFLINE'
              ? 'Tidak dapat memuat stasiun ini saat offline'
              : 'Gagal memuat stasiun ini'}
          </span>
          <button
            type="button"
            onClick={() => { void Promise.all([station.mutate(), board.mutate()]) }}
            className="bg-brand text-white font-bold px-4 py-2 rounded-lg cursor-pointer"
          >
            Coba Lagi
          </button>
        </article>
      </div>
    )
  })()

  return (
    <li className="home-enter" style={{ animationDelay: staggerDelay(index, CARD_STAGGER) }}>
      { content }
    </li>
  )
}

// Synchronous on purpose: reading localStorage in an effect meant one render
// with nothing to show, which put a full-screen spinner between the boot
// splash and the skeletons. This route is not in the prerender list
// (react-router.config.ts), so the component body only ever runs in the
// browser and localStorage is safe to touch directly. readSavedEntries
// swallows blocked storage (private mode) and corrupt values as an empty list.

// Same entrance wrapper as StationCard, for the same reason; see there.
function SavedRouteItem({ from, to, index }: { from: string, to: string, index: number }) {
  return (
    <li className="home-enter" style={{ animationDelay: staggerDelay(index, CARD_STAGGER) }}>
      <SavedRouteCard from={from} to={to} />
    </li>
  )
}

// Desktop: Temukan opens in the right pane instead of a sheet.
function PaneSearchCard() {
  const pane = usePane()
  const warm = () => {
    prefetchPanePages()
    prefetchSearchables()
  }
  // The index Temukan searches, warmed at idle like the phone card's.
  useEffect(() => {
    if (typeof requestIdleCallback !== 'function') {
      const timer = setTimeout(prefetchSearchables, 2000)
      return () => clearTimeout(timer)
    }
    const idle = requestIdleCallback(prefetchSearchables)
    return () => cancelIdleCallback(idle)
  }, [])
  return (
    <RailCard
      accent
      onIntent={warm}
      title="Mau ke mana?"
      subtitle={(
        <>
          Cari stasiun
          <br />
          & rute
        </>
      )}
      icon={<MagnifyingGlassIcon weight="bold" className="w-12 h-12 text-white" />}
      className="lg:hover:scale-102!"
      onClick={() => pane?.open('/search')}
    />
  )
}

// Desktop: Pengaturan opens in the right pane instead of a sheet.
function PaneSettingsCard() {
  const pane = usePane()
  // Warm the settings pages at idle, like the map and search cards warm theirs.
  useEffect(() => {
    if (typeof requestIdleCallback !== 'function') {
      const timer = setTimeout(prefetchPanePages, 2000)
      return () => clearTimeout(timer)
    }
    const idle = requestIdleCallback(prefetchPanePages)
    return () => cancelIdleCallback(idle)
  }, [])
  return (
    <RailCard
      onIntent={prefetchPanePages}
      title="Pengaturan"
      subtitle="Aplikasi"
      icon={<GearSixIcon weight="fill" className="w-12 h-12 text-slate-700" />}
      // Opens on the first page, like iPad and One UI Settings: the list moves
      // into the panel, so the pane must never sit empty.
      onClick={() => pane?.open('/settings/saved-stations')}
    />
  )
}

// The pane's page while one is open, else the feed. The feed stays mounted
// (hidden) so its cards keep their data and the masonry its layout, and fades
// back in when the pane closes (not on first load: the cards have their own entrance).
// Back from the map: false until any covering overlay clears. Flipped in a layout effect
// after a forced style flush, so the lifted layers transition down from the first frame
// instead of waiting a double rAF to have been painted.
function useReturnSettled(): [fromMap: boolean, settled: boolean] {
  const homeReturn = useMapMorphHomeReturn()
  const [fromMap] = useState(homeReturn !== null)
  const [settled, setSettled] = useState(!fromMap)
  useLayoutEffect(() => {
    if (settled || homeReturn === 'hold') return
    void document.body.offsetWidth
    setSettled(true)
  }, [settled, homeReturn])
  return [fromMap, settled]
}

function PaneOrFeed({ children }: { children: ReactNode }) {
  const pane = usePane()
  const leaving = useMapMorphLeaving()
  const [fromMap, settled] = useReturnSettled()
  const [returned, setReturned] = useState(fromMap)
  if (pane?.path && !returned) setReturned(true)
  return (
    <>
      <div
        className={clsx(
          'flex-1 min-w-0',
          pane?.path ? 'hidden' : returned && settled && !leaving && 'pane-enter-feed',
          (leaving || !settled) && 'opacity-0 transition-opacity duration-90 ease-linear'
        )}
      >
        {children}
      </div>
      {pane?.path ? <div className="flex-1 min-w-0 [--color-ground:var(--color-canvas)]"><DesktopPaneView /></div> : null}
    </>
  )
}

/*
 * Desktop's left panel. Normally the wordmark over the rail; while Settings is
 * open it drills in, iPad-style: "Pengaturan" with a way back, and the settings
 * list (rows swap the pane's page in place) where the rail was.
 *
 * Each slot (header, body) stacks both versions in one grid cell and swaps them
 * vertically: the outgoing one rises and fades, the incoming rises in from
 * below; closing plays the same transitions backwards. Both stay mounted so the
 * exit can animate and the rail keeps its state; the hidden one is inert.
 */
// The outgoing side fades fast and the incoming one waits until it is moving,
// so the two never sit half-visible on top of each other; both slide on the spring.
const SWAP = 'motion-reduce:translate-y-0'
const swapOut = { transition: 'translate 240ms var(--ease-ios-spring), opacity 90ms linear' }
const swapIn = (delayMs: number) => ({
  transition: `translate 240ms var(--ease-ios-spring) ${delayMs}ms, opacity 150ms linear ${delayMs + 30}ms`
})

// `active` picks one of the stacked layers; those before it wait above, those after below.
function PanelSwap({ active, layers, distance, delay }: { active: number, layers: ReactNode[], distance: 'sm' | 'md', delay?: boolean }) {
  // Away above (left behind) or below (yet to come); md for the taller body.
  const up = distance === 'sm' ? '-translate-y-5' : '-translate-y-8'
  const down = distance === 'sm' ? 'translate-y-5' : 'translate-y-8'
  const inStyle = swapIn(delay ? 25 : 0)
  return (
    <div className="grid">
      {layers.map((layer, index) => {
        const shown = index === active
        return (
          <div
            key={index}
            inert={!shown}
            aria-hidden={!shown || undefined}
            className={clsx('[grid-area:1/1]', SWAP, shown ? 'translate-y-0 opacity-100' : `${index < active ? up : down} opacity-0`)}
            style={shown ? inStyle : swapOut}
          >
            {layer}
          </div>
        )
      })}
    </div>
  )
}

function PanelBack({ label, title, onClick, as: Heading = 'h2' }: { label: string, title: string, onClick?: () => void, as?: 'h1' | 'h2' }) {
  return (
    <div className="h-6 mb-3 flex items-center gap-2">
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        className="-ml-1 rounded-full w-7 h-7 flex items-center justify-center cursor-pointer hover:bg-rose-100 transition-colors"
      >
        <CaretLeftIcon weight="bold" className="w-5 h-5" />
      </button>
      <Heading className="font-bold text-xl leading-6">{title}</Heading>
    </div>
  )
}

function DesktopPanel({ rail }: { rail: ReactNode }) {
  const pane = usePane()
  // Leaving for the map: every layer takes the "up" exit, the same lift Temukan and Pengaturan play.
  const leaving = useMapMorphLeaving()
  const [, settled] = useReturnSettled()
  const active = leaving || !settled ? 3 : pane?.path?.startsWith('/settings') ? 1 : pane?.path === '/search' ? 2 : 0
  const list = useMemo(() => (pane ? { select: pane.select, activePath: pane.path } : { select: () => {}, activePath: null }), [pane])
  // Mounted from the first open on, so closing can play its exit.
  const [searchSeen, setSearchSeen] = useState(active === 2)
  if (active === 2 && !searchSeen) setSearchSeen(true)

  return (
    <div className="flex flex-col gap-3">
      <PanelSwap
        active={active}
        distance="sm"
        layers={[
          <img key="feed" src={CommuteLogotype} alt="Commute" className="h-6 mb-3" />,
          <PanelBack key="settings" label="Tutup pengaturan" title="Pengaturan" onClick={pane?.close} />,
          <PanelBack key="search" label="Tutup pencarian" title="Temukan" onClick={pane?.close} as="h1" />
        ]}
      />
      <PanelSwap
        active={active}
        distance="md"
        delay
        layers={[
          <div key="feed" className="flex flex-col gap-3">{rail}</div>,
          <SettingsListContext.Provider key="settings" value={list}>
            <SettingsList />
          </SettingsListContext.Provider>,
          // Its own scroller under the header (py-6 + header 36 + gap 12 = 96px), so the panel never outgrows the screen.
          <div key="search" className="max-h-[calc(100dvh-96px)] overflow-y-auto [scrollbar-width:thin] -mx-2 px-2 pb-6 mask-b-from-[calc(100%-1.5rem)]">
            {searchSeen ? <TemukanPanel /> : null}
          </div>
        ]}
      />
    </div>
  )
}

/*
 * Home's route, which Temukan and Settings are children of. On desktop an entry
 * opened from home (pane state) shows the feed with the child in its right
 * pane; on phone (sheet state) the feed with the child's sheet over it, which its
 * rail card draws (nav-buttons/sheet-button.tsx). Otherwise a child is its own page.
 */
export default function Home() {
  const location = useLocation()
  const outlet = useOutlet()
  const isDesktop = useIsDesktop()
  const inPane = isDesktop && paneStateOf(location) !== null
  const inSheet = !isDesktop && isSheetEntry(location)
  if (location.pathname !== '/' && !inPane && !inSheet) return outlet
  return <HomePage outlet={inPane ? outlet : null} />
}

function HomePage({ outlet }: { outlet: ReactNode }) {
  const [entries] = useState<SavedEntry[]>(readSavedEntries)
  const networkStatus = useNetworkStatus()
  const { isInstallable, showIOSInstructions, isStandalone, promptInstall } = useInstall()
  const [showInstallBanner, setShowInstallBanner] = useState(() => {
    try {
      return localStorage.getItem('is-install-banner-dismissed') !== 'true'
    } catch {
      // A dismissal that can't persist would nag on every load — prefer hidden.
      return false
    }
  })
  const canInstall = (isInstallable || showIOSInstructions) && !isStandalone
  const isDesktop = useIsDesktop()
  // The rail's entrance has finished by then (3 cards, staggered, 300ms each).
  // Back from the map the rail must hold still: the phone shrink lands on its card.
  const homeReturn = useMapMorphHomeReturn()
  const [railEntering, setRailEntering] = useState(homeReturn === null)
  useEffect(() => {
    const timer = setTimeout(() => setRailEntering(false), 1000)
    return () => clearTimeout(timer)
  }, [])

  // Built as a list so the rail's entrance stagger indexes cleanly off it.
  const navItems = [
    // Wide on desktop: 2% hover zoom (~7px, like the small cards' 5%). At 5% the
    // wider card left a repaint smear in Edge at fractional display scaling.
    { key: 'search', railClassName: 'ml-4 lg:ml-2', node: isDesktop ? <PaneSearchCard /> : <SearchStationsButton /> },
    { key: 'map', railClassName: '', node: <MapButton /> },
    { key: 'settings', railClassName: canInstall ? '' : 'mr-4 lg:mr-2', node: isDesktop ? <PaneSettingsCard /> : <SettingsButton /> }
  ]

  const handleDismissInstallBannerButton = () => {
    localStorage.setItem('is-install-banner-dismissed', 'true')
    setShowInstallBanner(false)
  }

  const handleInstallBannerButton = async () => {
    const result = await promptInstall()
    if (result) {
      localStorage.setItem('is-install-banner-dismissed', 'true')
      setShowInstallBanner(false)
    }
  }

  const notices = (
    <>
      {networkStatus === 'OFFLINE' && (
        <div className="text-amber-950 bg-amber-100 flex flex-row gap-2 rounded-xl p-4 font-semibold">
          <WarningIcon weight="duotone" className="w-6 h-6" />
          Kamu sedang offline, data mungkin tidak up-to-date
        </div>
      )}

      {showInstallBanner && canInstall && (
        <div data-raised-rose className="text-amber-950 bg-rose-100 flex flex-col gap-3 rounded-xl p-4 font-semibold">
          { isInstallable && (
            <>
              Instal Commute ke perangkatmu biar tinggal tap kalo mau cek jadwal!
              <button onClick={handleInstallBannerButton} className="flex flex-row text-center bg-brand text-white items-center justify-center rounded-lg px-4 py-2 gap-2 cursor-pointer">
                <DownloadSimpleIcon weight="bold" className="w-6 h-6" />
                {' '}
                Instal Sekarang
              </button>
            </>
          )}
          { showIOSInstructions && (
            <>
              Tambahkan Commute ke Home Screen iPhone-mu biar tinggal tap kalo mau cek jadwal!
              <Link to="/settings/installation" className="flex flex-row text-center bg-brand text-white items-center justify-center rounded-lg px-4 py-2 gap-2 cursor-pointer">
                <InfoIcon weight="bold" className="w-6 h-6" />
                {' '}
                Lihat Caranya
              </Link>
            </>
          )}
          <button onClick={handleDismissInstallBannerButton} className="flex flex-row text-center bg-rose-50 text-brand items-center justify-center rounded-lg px-4 py-2 gap-2 font-bold cursor-pointer">
            Nanti Saja
          </button>
        </div>
      )}
    </>
  )

  const items = entries.map((entry, index) => isSavedRoute(entry)
    ? <SavedRouteItem key={entryKey(entry)} from={entry.from} to={entry.to} index={index} />
    : <StationCard key={entry} stationId={entry} index={index} />)

  if (isDesktop) {
    // Desktop: the rail stands up as a panel on the left (the primary card full
    // width, the other two under it) and the saved places fill a masonry beside it.
    return (
      <DesktopPaneProvider outlet={outlet}>
        <main className="w-full min-h-screen" data-nosnippet>
          <div className="max-w-6xl mx-auto px-6 flex gap-8 items-start">
            {/* w-87: exactly two rail cards (2 × 168px + the 12px gap). */}
            <aside className="w-87 shrink-0 sticky top-0 py-6" aria-label="Navigasi utama">
              <DesktopPanel
                rail={(
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      {navItems.map((item, index) => (
                        <div
                          key={item.key}
                          // The rise plays once: the rail is hidden, not unmounted, while
                          // Settings has the panel, and showing it again would replay it.
                          className={clsx(railEntering && 'home-enter-nav', index === 0 && 'col-span-2')}
                          style={railEntering ? { animationDelay: staggerDelay(index, NAV_STAGGER) } : undefined}
                        >
                          {item.node}
                        </div>
                      ))}
                    </div>
                    {notices}
                  </>
                )}
              />
            </aside>
            {/* pt-13: the first headings' text starts level with the search card, not the
              wordmark. Card top = py-6 24 + wordmark h-6 24 + mb-3 12 + gap-3 12 = 72,
              less the heading's own pt-5 20. */}
            <PaneOrFeed>
              <div className="flex-1 min-w-0 pt-13 pb-10">
                {entries.length > 0
                  ? <Masonry columns={2} gap={8} aria-label="Daftar stasiun dan rute tersimpan">{items}</Masonry>
                  : <EmptyState mode="NO_SAVED" railSide="kiri" />}
              </div>
            </PaneOrFeed>
          </div>
        </main>
      </DesktopPaneProvider>
    )
  }

  return (
    // data-nosnippet: Googlebot renders the empty state, and without it the
    // snippet was "Klik tombol Mau ke mana?…" instead of the description.
    <main className="w-full min-h-screen" data-nosnippet>
      {(networkStatus === 'OFFLINE' || (showInstallBanner && canInstall)) && (
        <div className="px-4 max-w-3xl mx-auto mt-8 flex flex-col gap-4">{notices}</div>
      )}

      {entries.length > 0
        ? (
            <ul className="flex flex-col gap-5 pb-42 max-w-3xl mx-auto" aria-label="Daftar stasiun dan rute tersimpan">
              {items}
            </ul>
          )
        : (
            <EmptyState mode="NO_SAVED" />
          )}
      {/* w-full, not w-screen: 100vw includes the scrollbar gutter, which would
          center the rail 7.5px off the feed's grid on classic-scrollbar
          platforms (a fixed element's 100% resolves against the viewport minus
          the scrollbar, same as the flow content). */}
      <nav className="fixed bottom-0 py-4 bg-gradient-to-t from-50% from-canvas to-transparent w-full z-20" aria-label="Navigasi utama">
        {/* Three cards can't fit a phone (510px against ~380px usable at 412px
            wide), so the rail scrolls by design. The accent primary card is
            always the first thing in view, and the right-edge fade signals
            there's more — the previous `no-scrollbar` hid that entirely, which
            is why Peta and Setelan read as missing rather than off-screen.
            Fare is no longer here: the search sheet's route mode covers it. */}
        {/* py-2/-my-2: overflow-x-auto computes overflow-y to auto as well, so
            the rail clips vertically too and shaves the cards' hover scale (and
            their shadow) off the top and bottom. The padding gives that growth
            room without changing the rail's layout height. */}
        <div className="w-full max-w-3xl mx-auto flex gap-3 overflow-x-auto py-2 -my-2 no-scrollbar [mask-image:linear-gradient(to_right,black_calc(100%-2rem),transparent)] lg:[mask-image:none]">
          {navItems.map((item, index) => (
            <div
              key={item.key}
              // The entrance rides a wrapper, not the card: the button owns
              // `transition-transform` for its hover scale and a headlessui
              // Transition for its face, and a third writer on that element
              // would fight both.
              className={clsx(railEntering && 'home-enter-nav', 'shrink-0', item.railClassName)}
              style={railEntering ? { animationDelay: staggerDelay(index, NAV_STAGGER) } : undefined}
            >
              { item.node }
            </div>
          ))}
        </div>
      </nav>
    </main>
  )
}
