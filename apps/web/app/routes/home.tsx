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
import CommuteCard, { useHasCommute } from '~/components/commute-card'
import SavedRouteCard from '~/components/saved-route-card'
import { useCommutePlaces, withoutCommute } from 'utils/commute-places'
import { entryKey, isSavedRoute, readSavedEntries, type SavedEntry } from 'utils/saved-stations'
import { HOME_PAGE_DESCRIPTION, HOME_PAGE_TITLE } from '~/lib/page-titles'
import { splitSponsor } from 'utils/labels'
import Masonry from '~/components/masonry'
import RailCard from '~/components/nav-buttons/rail-card'
import SettingsList from '~/components/settings-sheet/settings-list'
import { SettingsListContext } from '~/components/settings-sheet/settings-item'
import { DesktopPaneProvider, DesktopPaneView, paneStateOf, prefetchPanePages, usePane } from '~/components/desktop-pane'
import { prefetchSearchables } from '~/hooks/use-searchables'
import SearchHotkeyHint from '~/components/search-hotkey-hint'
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

/** Most placeholders, so the skeleton is never taller than the content. */
const MAX_SKELETON_LINES = 3

/** `railSide`: where the hint points. */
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

/** The entrance is on the <li>, so it plays once, whatever is inside. */
function StationCard({ stationId, index = 0 }: { stationId: string, index?: number }) {
  const [operator, code] = stationId.split(/-/g)
  const station = useSWR<StandardResponse<Station>>(new URL(`/stations/${operator}/${code}`, import.meta.env.VITE_API_BASE_URL).href, fetcher, swrConfig)
  // The service day. See station-content's timetableUrl.
  const day = serviceDayOf(new Date(), operator)
  // TJ has frequencies, not a timetable.
  const usesHeadway = operator === 'TJ'
  const timetable = useSWR<StandardResponse<CompactLineGroupedTimetable>>(usesHeadway ? null : new URL(`/stations/${operator}/${code}/timetable/grouped?compact=1&day=${day}`, import.meta.env.VITE_API_BASE_URL).href, fetcher, swrConfig)
  const headway = useSWR<StandardResponse<HeadwayRow[]>>(usesHeadway ? new URL(`/stations/${operator}/${code}/headway?day=${day}`, import.meta.env.VITE_API_BASE_URL).href : null, fetcher, swrConfig)
  const board = usesHeadway ? headway : timetable
  const frequencies = headway.data?.data ?? []
  const timetableData = timetable.data?.data
  const nextDayLine = useNextDayTimetable(operator, code)
  const networkStatus = useNetworkStatus()

  /** Keep padding on the branches; the loaded card has its own. */
  const content = (() => {
    if (station.isLoading) {
      // Fade and pulse on separate elements; `animation` is one property.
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
                // A placeholder per line, close to the real height.
                <div className="content-fade">
                  <div className="flex flex-col gap-4 mx-4 animate-pulse">
                    {/* A headway row is one line. */}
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
                  // Fades in over the skeleton.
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

    // A small card with a retry. Never the empty state; this station is saved.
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

// Read right away, or a spinner flashes. Safe, since this page isn't prerendered.

/** Same entrance as StationCard. */
function SavedRouteItem({ from, to, index }: { from: string, to: string, index: number }) {
  return (
    <li className="home-enter" style={{ animationDelay: staggerDelay(index, CARD_STAGGER) }}>
      <SavedRouteCard from={from} to={to} />
    </li>
  )
}

/** Desktop: Temukan opens in the pane. */
function PaneSearchCard() {
  const pane = usePane()
  const warm = () => {
    prefetchPanePages()
    prefetchSearchables()
  }
  // Warm the search index when idle.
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
      hint={<SearchHotkeyHint className="bg-black/20 text-white" />}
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

/** Desktop: Pengaturan opens in the pane. */
function PaneSettingsCard() {
  const pane = usePane()
  // Warm the settings pages when idle.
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
      // Open the first page, so the pane is never empty.
      onClick={() => pane?.open('/settings/saved-stations')}
    />
  )
}

/**
 * The pane's page, or the feed, which stays mounted but hidden. Back from the map, wait for the
 * overlay, then transition from the first frame.
 */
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

// Desktop's left panel: the wordmark and rail, or Temukan and Settings. Both stay mounted and slide
// past each other; the hidden one is inert.
/** The old side fades fast and the new one waits, so they never overlap. */
const SWAP = 'motion-reduce:translate-y-0'
const swapOut = { transition: 'translate 240ms var(--ease-ios-spring), opacity 90ms linear' }
const swapIn = (delayMs: number) => ({
  transition: `translate 240ms var(--ease-ios-spring) ${delayMs}ms, opacity 150ms linear ${delayMs + 30}ms`
})

/** `active` picks a layer. Earlier ones wait above, later ones below. */
function PanelSwap({ active, layers, distance, delay }: { active: number, layers: ReactNode[], distance: 'sm' | 'md', delay?: boolean }) {
  // md for the taller body.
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
  // Leaving for the map, everything lifts.
  const leaving = useMapMorphLeaving()
  const [, settled] = useReturnSettled()
  const active = leaving || !settled ? 3 : pane?.path?.startsWith('/settings') ? 1 : pane?.path === '/search' ? 2 : 0
  const list = useMemo(() => (pane ? { select: pane.select, activePath: pane.path } : { select: () => {}, activePath: null }), [pane])
  // Stays mounted once opened, for its exit.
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
          // Scrolls by itself under the header (96px).
          <div key="search" className="max-h-[calc(100dvh-96px)] overflow-y-auto [scrollbar-width:thin] -mx-2 px-2 pb-6 mask-b-from-[calc(100%-1.5rem)]">
            {searchSeen ? <TemukanPanel /> : null}
          </div>
        ]}
      />
    </div>
  )
}

/**
 * Home, with Temukan and Settings as children: in the pane on desktop, a sheet on phones. See
 * nav-buttons/sheet-button.tsx.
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
  const places = useCommutePlaces()
  const hasCommute = useHasCommute()
  const networkStatus = useNetworkStatus()
  const { isInstallable, showIOSInstructions, isStandalone, promptInstall } = useInstall()
  const [showInstallBanner, setShowInstallBanner] = useState(() => {
    try {
      return localStorage.getItem('is-install-banner-dismissed') !== 'true'
    } catch {
      // Can't be saved, so hide it rather than nag.
      return false
    }
  })
  const canInstall = (isInstallable || showIOSInstructions) && !isStandalone
  const isDesktop = useIsDesktop()
  // After the rail's entrance. Back from the map, it must stay still.
  const homeReturn = useMapMorphHomeReturn()
  const [railEntering, setRailEntering] = useState(homeReturn === null)
  useEffect(() => {
    const timer = setTimeout(() => setRailEntering(false), 1000)
    return () => clearTimeout(timer)
  }, [])

  // A list, for the stagger.
  const navItems = [
    // 2% on desktop. More leaves a smear in Edge.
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

  // The commute card already shows its own two routes.
  const items = (hasCommute ? withoutCommute(entries, places) : entries).map((entry, index) => {
    const position = hasCommute ? index + 1 : index
    return isSavedRoute(entry)
      ? <SavedRouteItem key={entryKey(entry)} from={entry.from} to={entry.to} index={position} />
      : <StationCard key={entry} stationId={entry} index={position} />
  })
  if (hasCommute) items.unshift(<li key="commute" className="home-enter"><CommuteCard /></li>)

  if (isDesktop) {
    // Desktop: the rail on the left, saved places beside it.
    return (
      <DesktopPaneProvider outlet={outlet}>
        <main className="w-full min-h-screen" data-nosnippet>
          <div className="max-w-6xl mx-auto px-6 flex gap-8 items-start">
            {/* w-87: two rail cards and their gap. */}
            <aside className="w-87 shrink-0 sticky top-0 py-6" aria-label="Navigasi utama">
              <DesktopPanel
                rail={(
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      {navItems.map((item, index) => (
                        <div
                          key={item.key}
                          // Once only; showing it again would replay it.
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
            {/* pt-13 lines the first heading up with the search card. */}
            <PaneOrFeed>
              <div className="flex-1 min-w-0 pt-13 pb-10">
                {items.length > 0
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
    // Or Google quotes the empty state.
    <main className="w-full min-h-screen" data-nosnippet>
      {(networkStatus === 'OFFLINE' || (showInstallBanner && canInstall)) && (
        <div className="px-4 max-w-3xl mx-auto mt-8 flex flex-col gap-4">{notices}</div>
      )}

      {items.length > 0
        ? (
            <ul className="flex flex-col gap-5 pb-42 max-w-3xl mx-auto" aria-label="Daftar stasiun dan rute tersimpan">
              {items}
            </ul>
          )
        : (
            <EmptyState mode="NO_SAVED" />
          )}
      {/* w-full, not w-screen, which includes the scrollbar. */}
      <nav className="fixed bottom-0 py-4 bg-gradient-to-t from-50% from-canvas to-transparent w-full z-20" aria-label="Navigasi utama">
        {/* Scrolls by design; three cards don't fit. The fade shows there are more. */}
        {/* Room for the cards' hover and shadow, which scrolling clips. */}
        <div className="w-full max-w-3xl mx-auto flex gap-3 overflow-x-auto py-2 -my-2 no-scrollbar [mask-image:linear-gradient(to_right,black_calc(100%-2rem),transparent)] lg:[mask-image:none]">
          {navItems.map((item, index) => (
            <div
              key={item.key}
              // On a wrapper; the button has transitions of its own.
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
