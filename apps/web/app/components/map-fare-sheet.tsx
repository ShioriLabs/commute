import { useMemo, useRef, type MutableRefObject, type ReactNode } from 'react'
import { ArrowSquareOutIcon, XIcon } from '@phosphor-icons/react'
import { Link } from 'react-router'
import { buildFarePath } from 'utils/fare-url'
import { lineInk } from 'utils/oklch'
import { useIsDesktop } from '~/hooks/is-desktop'
import { useSheetSnap, type ExternalDrag } from './bottom-sheet'
import DetailSurface from './detail-surface'
import FarePanel from './fare-sheet/fare-panel'
import OtwShortcuts from './fare-sheet/otw-shortcuts'
import FareShareButton from './fare-sheet/fare-share-button'
import SaveRouteButton from './fare-sheet/save-route-button'
import type { FareQuery } from './fare-sheet/use-fare-query'
import type { MorphOrigin } from '~/lib/box-morph'

interface MapFareSheetProps {
  open: boolean
  // The map's fare chip, when this opening grew out of it.
  morphFrom?: ReactNode
  // Desktop: the control the card grows out of (the rail's search bar).
  openFrom?: MorphOrigin
  // A drag begun on that chip, driving this sheet's height.
  externalDragRef?: MutableRefObject<ExternalDrag | null>
  onFrame?: (heightPx: number, progress: number, dockCentreY: number | null) => void
  // Snap this opening lands on.
  initialSnap?: 'peek' | 'full'
  /*
   * The map route's single FareQuery. Owned there rather than here because this
   * component unmounts when the sheet closes (DetailSurface renders null) and
   * the pair has to outlive that — and because the same query feeds the route
   * overlay and the chip, which is what keeps all three on one SWR entry.
   */
  query: FareQuery
  /*
   * Journey selection, owned by the map route.
   *
   * This sheet is the only surface that does not own it: the map draws the
   * selected journey on the canvas behind it and prices it in the chip, so the
   * choice has to outlive a sheet that unmounts on close.
   */
  selectedIndex: number
  onSelectIndex: (index: number) => void
  /*
   * Fires when the exit begins, where onClose fires only once it has finished.
   * The map moves its camera off this: the surface stays mounted for the whole
   * 250ms slide, so waiting for onClose would inset the map until after the
   * card had already left.
   */
  onDismissStart?: () => void
  onClose: () => void
  // The selected journey's key, so a shared link reopens on the same route.
  shareKey?: string | null
  /*
   * Phone map: float the title over the map, the scrim
   * washed in these colours (the selected journey's ridden lines). Save and
   * share dock above the sheet. See StationSheet for the other props.
   */
  floatingTints?: readonly string[]
  onFloatingHeaderHeight?: (px: number) => void
  // Phone map: arm the map's station pick for that end; the sheet closes first.
  onPickOnMap?: (end: 'from' | 'to') => void
}

// Keep in step with --color-brand (app.css): the tint until a pair resolves.
const BRAND_TINT = ['#F55875']

const HEADER_BUTTON = 'rounded-full leading-0 flex items-center justify-center w-9 h-9 text-slate-700 cursor-pointer'
const DOCK_PILL = 'rounded-full leading-0 flex items-center justify-center p-3 bg-paper text-brand inset-ring-1 inset-ring-edge/5 cursor-pointer'

// The page's save/share, faded in over the second half of the rise as the dock
// pills fade out over the first (BottomSheet), so the two never show together.
function PageActions({ children }: { children: React.ReactNode }) {
  const settledFull = useSheetSnap() === 'full'
  return (
    <div
      className="flex gap-1 shrink-0"
      style={{ opacity: 'calc(2 * var(--sheet-progress, 0) - 1)' }}
      inert={!settledFull}
    >
      {children}
    </div>
  )
}

/*
 * The fare panel on the map's detail surface: a draggable bottom sheet on
 * phones, a side pane on desktop — the same surface station and hub details
 * use, so checking a fare is something you do on the map rather than somewhere
 * you go instead of it.
 *
 * Reuses FarePanel, not FareSheet: FareSheet wraps the panel in its own
 * overflow-y-auto section (which would nest a scroll container inside
 * BottomSheet's hand-driven scrollTop) and leans on Headless UI's DialogTitle
 * and CloseButton, neither of which works outside a Dialog. The header below is
 * the local equivalent, mirroring station-sheet.tsx's.
 */
export default function MapFareSheet({
  open,
  initialSnap,
  morphFrom,
  openFrom,
  externalDragRef,
  onFrame,
  query,
  selectedIndex,
  onSelectIndex,
  onDismissStart,
  onClose,
  shareKey,
  floatingTints,
  onFloatingHeaderHeight,
  onPickOnMap
}: MapFareSheetProps) {
  const { pairFromId, pairToId, criteria } = query
  // Built from the fetched pair: TJ topology-only halte resolve to null.
  const farePath = buildFarePath(pairFromId, pairToId, criteria)
  const isDesktop = useIsDesktop()
  const docked = !!floatingTints && !isDesktop
  const hasPair = !!(pairFromId && pairToId && pairFromId !== pairToId)
  const hasDock = docked && hasPair

  // The header render hands out the animated close; picking on the map uses it.
  const closeRef = useRef<() => void>(() => {})
  const pickOnMap = useMemo(() => (onPickOnMap
    ? (end: 'from' | 'to') => {
        closeRef.current()
        onPickOnMap(end)
      }
    : undefined), [onPickOnMap])

  const save = (className?: string) => <SaveRouteButton fromId={pairFromId} toId={pairToId} className={className} />
  const share = (className?: string) => <FareShareButton fromId={pairFromId} toId={pairToId} criteria={criteria} journeyKey={shareKey} className={className} />

  return (
    <DetailSurface
      open={open}
      morphFrom={morphFrom}
      openFrom={openFrom}
      externalDragRef={externalDragRef}
      onFrame={onFrame}
      initialSnap={initialSnap}
      onDismissStart={onDismissStart}
      onClose={onClose}
      ariaLabel="Cek tarif"
      headerDivider={false}
      // Desktop floats too (SidePane's aura card); only the phone docks save/share and becomes a page.
      floatingHeader={floatingTints ? { tints: floatingTints.length ? floatingTints : BRAND_TINT } : undefined}
      onFloatingHeaderHeight={onFloatingHeaderHeight}
      dock={hasDock
        ? (
            <div className="flex gap-2 justify-end">
              {save(DOCK_PILL)}
              {share(DOCK_PILL)}
            </div>
          )
        : undefined}
      header={(close) => {
        closeRef.current = close
        if (isDesktop && floatingTints) {
          return (
            <div className="flex items-center justify-between gap-3">
              <h2 className="flex-1 min-w-0 font-bold text-3xl truncate" style={{ color: lineInk(floatingTints.length ? floatingTints : BRAND_TINT) ?? undefined }}>OTW</h2>
              <div className="flex gap-1 shrink-0 -mr-2">
                {save(HEADER_BUTTON)}
                {share(HEADER_BUTTON)}
                <button type="button" onClick={close} aria-label="Tutup cek tarif" className={HEADER_BUTTON}>
                  <XIcon weight="bold" className="w-5 h-5" />
                </button>
              </div>
            </div>
          )
        }
        return docked
          ? (
              <div className="flex items-center justify-between gap-3">
                <h2 className="floating-header-lead floating-name-ink flex-1 min-w-0 font-bold text-xl truncate">OTW</h2>
                <PageActions>
                  {save(HEADER_BUTTON)}
                  {share(HEADER_BUTTON)}
                </PageActions>
                <button type="button" onClick={close} aria-label="Tutup cek tarif" className={HEADER_BUTTON}>
                  <XIcon weight="bold" className="w-5 h-5" />
                </button>
              </div>
            )
          : (
            // px-2 on the handle strip's px-6 puts the title at 32px, over the
            // text inside the boxes below it.
              <div className="px-2 flex gap-4 items-center justify-between">
                <h2 className="font-bold text-xl truncate">OTW</h2>
                <div className="flex gap-4 shrink-0">
                  {save()}
                  {share()}
                  <button
                    type="button"
                    onClick={close}
                    aria-label="Tutup cek tarif"
                    className="rounded-full leading-0 flex items-center justify-center w-8 h-8 cursor-pointer"
                  >
                    <XIcon weight="bold" className="w-6 h-6" />
                  </button>
                </div>
              </div>
            )
      }}
    >
      {ready => (ready
        ? (
            // px-4, the box margin: FarePanel insets its own free text by
            // another px-4, so text lands at 32px as on /fare.
            <div className="px-4 pb-8" data-sheet-static data-tinted-boxes={docked || undefined}>
              <FarePanel
                query={query}
                selectedIndex={selectedIndex}
                onSelectIndex={onSelectIndex}
                empty={floatingTints ? <OtwShortcuts query={query} onPickOnMap={pickOnMap} /> : undefined}
                // Docked, dragging up is the page.
                footer={farePath && !docked
                  ? (
                      <Link
                        to={farePath}
                        data-unroll-fade
                        className="mt-4 flex items-center justify-center gap-2 text-sm font-semibold text-slate-600 cursor-pointer"
                      >
                        Buka halaman tarif
                        <ArrowSquareOutIcon weight="bold" className="w-4 h-4" />
                      </Link>
                    )
                  : null}
              />
            </div>
          )
        : (
            <div className="px-4 pt-4">
              <div className="animate-pulse w-full h-32 bg-slate-200 rounded-lg" />
            </div>
          ))}
    </DetailSurface>
  )
}
