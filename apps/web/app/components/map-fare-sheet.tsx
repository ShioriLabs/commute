import { useMemo, useRef, type MutableRefObject, type ReactNode } from 'react'
import { XIcon } from '@phosphor-icons/react'
import clsx from 'clsx'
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
  /** The chip this opening grew from. */
  morphFrom?: ReactNode
  /** Desktop: the control it grows from. */
  openFrom?: MorphOrigin
  /** A drag that began on the chip. */
  externalDragRef?: MutableRefObject<ExternalDrag | null>
  onFrame?: (heightPx: number, progress: number, dockCentreY: number | null) => void
  /** Where it opens. */
  initialSnap?: 'peek' | 'full'
  /** Owned by the map, since this unmounts and the chip needs it too. */
  query: FareQuery
  /** Owned by the map, which draws the chosen journey. */
  selectedIndex: number
  onSelectIndex: (index: number) => void
  /** Fires as the exit begins, so the camera moves in time. */
  onDismissStart?: () => void
  onClose: () => void
  /** So a shared link opens the same route. */
  shareKey?: string | null
  /** Float the title over these colours. See StationSheet. */
  floatingTints?: readonly string[]
  onFloatingHeaderHeight?: (px: number) => void
  /** Pick this end on the map. The sheet closes first. */
  onPickOnMap?: (end: 'from' | 'to') => void
}

/** The tint without a pair. Keep in step with --color-brand. */
const BRAND_TINT = ['#F55875']

const HEADER_BUTTON = 'rounded-full leading-0 flex items-center justify-center w-9 h-9 text-slate-700 cursor-pointer'
/** Like the map's own buttons. */
const BESIDE_BUTTON = 'leading-0 flex items-center justify-center w-11 h-11 bg-ground/90 backdrop-blur shadow-lg text-slate-700 cursor-pointer starting:opacity-0'
const DOCK_PILL = 'rounded-full leading-0 flex items-center justify-center p-3 bg-paper text-brand inset-ring-1 inset-ring-edge/5 cursor-pointer'

/** Fades in over the second half of the rise, as the dock fades out over the first. */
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

/** The fare panel on the map. Not FareSheet, which needs a Dialog and scrolls by itself. */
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
  const isDesktop = useIsDesktop()
  const docked = !!floatingTints && !isDesktop
  const hasPair = !!(pairFromId && pairToId && pairFromId !== pairToId)
  const hasDock = docked && hasPair
  // On desktop the buttons go beside the card.
  const beside = isDesktop && !!floatingTints

  /** Picking on the map closes with the exit. */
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
      // Only phones dock the buttons.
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
      beside={beside
        ? close => (
          <div data-connected="column" className="flex flex-col gap-0.75">
            <button type="button" onClick={close} aria-label="Tutup cek tarif" className={BESIDE_BUTTON}>
              <XIcon weight="bold" className="w-5 h-5" />
            </button>
            {share(BESIDE_BUTTON)}
            {/* Last, so it can detach once saved. */}
            {save(clsx(BESIDE_BUTTON, 'data-saved:bg-brand data-saved:text-white'))}
          </div>
        )
        : undefined}
      header={(close) => {
        closeRef.current = close
        if (beside) return null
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
            // Line the title up with the boxes' text.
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
            // FarePanel adds its own 16px, so text lands at 32px as on /fare.
            <div className={clsx('px-4 pb-8', beside && '-mt-1')} data-sheet-static data-tinted-boxes={docked || undefined}>
              <FarePanel
                query={query}
                selectedIndex={selectedIndex}
                onSelectIndex={onSelectIndex}
                empty={floatingTints ? <OtwShortcuts query={query} onPickOnMap={pickOnMap} /> : undefined}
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
