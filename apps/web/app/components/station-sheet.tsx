import { useContext, useEffect, useMemo, useRef } from 'react'
import clsx from 'clsx'
import { usePaneStack } from './pane-stack/context'
import { ArrowSquareOutIcon, ArrowLeftIcon } from '@phosphor-icons/react'
import DetailSurface from './detail-surface'
import type { DockTarget } from './bottom-sheet'
import StationActions from './station-actions'
import { useIsDesktop } from '~/hooks/is-desktop'
import ExitLink from './exit-link'
import StationContent, { JadwalLink, StationPillActions, useStationDensity, useStationHeader } from './station-content'
import DensityBadge from './density-badge'
import { StationRoundels, useStationLines } from './station-roundels'
import { CompactTitle, PageTitleBlock, SHEET_PAGE_TITLE_TOP, pageTitleBackdrop } from './page-header'
import { lineInk } from 'utils/oklch'
import SheetCloseButton from './sheet-close-button'
import { PaneBackButton, RailYieldedContext, useFloatingPaneHeader } from './side-pane'
import { splitSponsor } from 'utils/labels'
import { SheetTitleSkeleton } from './skeletons'

interface StationSheetProps {
  operator: string | null
  code: string | null
  onClose: () => void
  onDismissStart?: () => void
  // Map-only: primes the map's pick-a-departure mode. Passed through to
  // StationContent's "Petunjuk Arah" button, composed with an animated close.
  onSelectDeparture?: (end: 'from' | 'to') => void
  onIsolateLine?: (key: string) => void
  /*
   * Phone map: float the header over the map, its scrim washed in these colours
   * (the station's lines; empty = neutral). Undefined keeps the header in the
   * sheet.
   */
  floatingTints?: readonly string[]
  onFloatingHeaderHeight?: (px: number) => void
  /*
   * Phone map: the route pill outside the sheet that rides up with it and
   * becomes this station's OTW. `onFrame` feeds it the sheet's height each
   * frame; `onDockChange` says whether this sheet has a dock to ride to;
   * `otwOpen` / `onOtwOpenChange` / `otwTriggerOutside` hand the docked
   * actions a trigger that lives on the map instead of in the row.
   */
  onFrame?: (heightPx: number, progress: number, dockCentreY: number | null, otwTarget: DockTarget | null) => void
  onDockChange?: (docked: boolean) => void
  otwOpen?: boolean
  onOtwOpenChange?: (open: boolean) => void
  otwTriggerOutside?: boolean
  // Map-only: isolate a line on the map. Closes the sheet on the way, like the
  // departure action, so the isolate it just produced is actually visible.
}

export default function StationSheet({ operator, code, onClose, onDismissStart, onSelectDeparture, onIsolateLine, floatingTints, onFloatingHeaderHeight, onFrame, onDockChange, otwOpen, onOtwOpenChange, otwTriggerOutside }: StationSheetProps) {
  const open = !!(operator && code)

  // The surface unmounts the instant `open` flips false, so closing via the
  // parent's state would skip the exit animation. The animated close handle is
  // only surfaced to the header render prop — capture it so the departure
  // action can lerp the sheet away like the X button does.
  const animatedCloseRef = useRef<() => void>(() => {})
  const stack = usePaneStack()
  // useMemo, not an inline arrow: StationContent is memoized against snap-drag
  // re-renders and this prop participates in its shallow compare.
  const handleSelectDeparture = useMemo(() => (onSelectDeparture
    ? (end: 'from' | 'to') => {
        onSelectDeparture(end)
        animatedCloseRef.current()
      }
    : undefined), [onSelectDeparture])

  /*
   * Same memo reasoning as above: StationContent compares this shallowly.
   *
   * Only closes the sheet when the line REPLACES it, which is the no-deck case.
   * With a deck the line is pushed OVER this station: closing would clear the
   * map's selection, which changes the deck's baseKey and collapses the very
   * card that was just pushed — no stack, and the line card disappears as fast
   * as it arrived.
   *
   * The animated close still has to run on the replacing path: the map clears
   * `selectedStation`, and a state change from outside flips `open` off, which
   * DetailSurface reports as a close without animating.
   */
  const handleIsolateLine = useMemo(() => (onIsolateLine
    ? (key: string) => {
        onIsolateLine(key)
        if (!stack?.canPush) animatedCloseRef.current()
      }
    : undefined), [onIsolateLine, stack?.canPush])

  /*
   * On a phone with the floating header, OTW and the pin dock above the sheet
   * instead of sitting in its content, and Jadwal goes (the full page keeps
   * it). The desktop pane keeps them inline. The id is the map's own
   * `OPERATOR-CODE`, the same one the departure action pins.
   */
  const isDesktop = useIsDesktop()
  const docked = !!floatingTints && !isDesktop
  // Desktop with the rail stepped aside: SidePane floats the header, and the pills float under it.
  const railYielded = useContext(RailYieldedContext)
  const desktopFloat = !!floatingTints && isDesktop && railYielded
  useEffect(() => {
    onDockChange?.(docked && open)
  }, [docked, open, onDockChange])

  return (
    <DetailSurface
      open={open}
      onClose={onClose}
      onDismissStart={onDismissStart}
      ariaLabel="Detail stasiun"
      onFrame={onFrame}
      // The desktop header's tint fades into the body; a rule would cut it.
      headerDivider={docked}
      floatingHeader={floatingTints ? { tints: floatingTints } : undefined}
      dock={operator && code && (docked || desktopFloat)
        ? docked
          ? (
              <StationActions
                variant="dock"
                stationId={`${operator}-${code}`}
                onSelectDeparture={handleSelectDeparture}
                extra={operator === 'TJ' ? undefined : <JadwalLink operator={operator} code={code} docked />}
                {...(otwTriggerOutside ? { otwOpen: !!otwOpen, onOtwOpenChange, hideTrigger: true } : {})}
              />
            )
          : <StationPillActions operator={operator} code={code} stationId={`${operator}-${code}`} onSelectDeparture={handleSelectDeparture} />
        : undefined}
      onFloatingHeaderHeight={onFloatingHeaderHeight}
      pageTitle={docked && operator && code ? <StationPageTitle operator={operator} code={code} /> : undefined}
      header={(close) => {
        animatedCloseRef.current = close
        return operator && code
          ? <StationPaneHeader operator={operator} code={code} onClose={close} docked={docked} />
          : null
      }}
    >
      {ready => (ready && operator && code
        ? (
            <StationContent
              operator={operator}
              code={code}
              onSelectDeparture={handleSelectDeparture}
              onIsolateLine={handleIsolateLine}
              dockedActions={docked}
              // Desktop card: the forecast moved into the header.
              densityInHeader={!docked}
              actionsElsewhere={desktopFloat}
            />
          )
        : (
            <div className="px-4 pt-4 flex flex-col gap-2 max-w-3xl mx-auto">
              <div className="animate-pulse w-full h-32 bg-slate-200 rounded-lg" />
            </div>
          ))}
    </DetailSurface>
  )
}

interface StationPaneHeaderProps {
  operator: string
  code: string
  onClose: () => void
  /** Present when this station is a card pushed over another one: shows a back
   * affordance, and `onClose` then means "dismiss the whole deck". */
  onBack?: () => void
  /*
   * In the phone map's floating header (the docked sheet). There it:
   * - carries the crowd forecast under the name, where it reads as the
   *   station's own status; the content drops its copy (StationContent
   *   `dockedActions`)
   * - drops the open-full-page button: dragging the sheet up already becomes
   *   the station page, in place
   * Off elsewhere: the desktop pane and pushed cards keep both as they were.
   */
  docked?: boolean
}

// Exported so a station pushed onto the pane stack gets the same header as the
// base card rather than a near-copy of it.
export function StationPaneHeader({ operator, code, onClose, onBack, docked }: StationPaneHeaderProps) {
  const densityRange = useStationDensity(operator, code)
  const { header } = useStationHeader(operator, code)
  const lines = useStationLines(operator, code, header.lines)
  const { name, sponsor } = splitSponsor(header.name ?? '')
  if (!docked) {
    return (
      <DesktopStationHeader
        operator={operator}
        code={code}
        onClose={onClose}
        onBack={onBack}
        isLoading={header.isLoading}
        lines={lines}
        name={name}
        sponsor={sponsor}
        densityRange={densityRange}
      />
    )
  }
  return (
    <div className={clsx('relative flex justify-between gap-3', docked ? 'items-start' : 'items-center')}>
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          aria-label="Kembali"
          className="floating-header-lead floating-header-back shrink-0 -ml-2 rounded-full flex items-center justify-center w-9 h-9 text-slate-700 hover:bg-slate-100 cursor-pointer"
        >
          <ArrowLeftIcon weight="bold" className="w-5 h-5" />
        </button>
      )}
      <div className="floating-header-lead flex-1 min-w-0 flex flex-col gap-1">
        {header.isLoading
          ? (
              <SheetTitleSkeleton roundels={2} lines={docked ? 1 : 0} />
            )
          : (
              <>
                <StationRoundels lines={lines} operator={operator} size="SM" morph="roundels" />
                <h2 className="floating-name-ink font-bold text-xl truncate">
                  {docked
                    ? (
                        <>
                          <span data-morph="name" data-morph-text className="block">{name}</span>
                          {sponsor && <span data-morph="sponsor" data-morph-text className="block text-sm font-semibold opacity-75">{sponsor}</span>}
                        </>
                      )
                    : header.name}
                </h2>
                {docked && densityRange ? <div data-morph="density"><DensityBadge range={densityRange} variant="header" /></div> : null}
              </>
            )}
      </div>
      {docked && (
        <CompactTitle
          tints={lines.map(line => line.colorCode)}
          title={header.name}
          extra={<StationRoundels lines={lines} operator={operator} size="SM" />}
          className={clsx('floating-header-compact absolute top-0 right-14', onBack ? 'left-12' : 'left-2')}
        />
      )}
      {docked
        ? null
        : (
            <ExitLink
              to={`/stations/${operator}/${code}`}
              aria-label="Buka halaman stasiun lengkap"
              className="rounded-full flex items-center justify-center w-9 h-9 text-slate-700 hover:bg-slate-100"
            >
              <ArrowSquareOutIcon weight="bold" className="w-5 h-5" />
            </ExitLink>
          )}
      <SheetCloseButton docked={docked} onClick={onClose} label="Tutup detail stasiun" />
    </div>
  )
}

// Past this a 3xl name wraps to three lines in the 400px card (as page-header.tsx).
const LONG_NAME_CHARS = 20

/*
 * The desktop card's header, as the phone's station sheet: tinted with every
 * line's colour, roundels over a large name in the blended ink, a long sponsor
 * on its own line, the crowd forecast under it. The tint is a layer that bleeds
 * over SidePane's header padding, so the frame itself is untouched. The actions
 * follow as pills at the top of the body (StationPillActions).
 */
function DesktopStationHeader({ operator, code, onClose, onBack, isLoading, lines, name, sponsor, densityRange }: {
  operator: string
  code: string
  onClose: () => void
  onBack?: () => void
  isLoading: boolean
  lines: ReturnType<typeof useStationLines>
  name: string
  sponsor: string | null
  densityRange: ReturnType<typeof useStationDensity>
}) {
  const tints = lines.map(line => line.colorCode)
  const ink = lineInk(tints) ?? undefined
  const floating = useFloatingPaneHeader()
  return (
    <div className="relative isolate flex flex-col gap-3">
      {!floating && <div aria-hidden className="absolute -inset-x-6 -inset-y-4 -z-10" style={{ background: pageTitleBackdrop(tints) }} />}
      <div className="flex items-start gap-2">
        {onBack && <PaneBackButton onClick={onBack} />}
        {/* Stacked, the back takes this row and the roundels drop under it */}
        <div className="flex-1 min-w-0 pt-1">
          {onBack
            ? null
            : isLoading
              ? <div aria-hidden className="flex gap-1 animate-pulse">{[0, 1].map(i => <div key={i} className="w-9 h-9 rounded-full bg-slate-200/70" />)}</div>
              : <StationRoundels lines={lines} operator={operator} size="MD" />}
        </div>
        <ExitLink
          to={`/stations/${operator}/${code}`}
          aria-label="Buka halaman stasiun lengkap"
          className="shrink-0 rounded-full flex items-center justify-center w-9 h-9 text-slate-700 hover:bg-white/60"
        >
          <ArrowSquareOutIcon weight="bold" className="w-5 h-5" />
        </ExitLink>
        <span className="-mr-2"><SheetCloseButton onClick={onClose} label="Tutup detail stasiun" /></span>
      </div>
      {onBack && !isLoading ? <StationRoundels lines={lines} operator={operator} size="MD" /> : null}
      {isLoading
        ? <div aria-hidden className="animate-pulse text-3xl leading-tight h-lh w-48 bg-slate-200/70 rounded-lg" />
        : (
            <h2 className="flex flex-col font-bold leading-tight" style={{ color: ink }}>
              <span className={name.length > LONG_NAME_CHARS ? 'text-2xl' : 'text-3xl'}>{name}</span>
              {sponsor && <span className="text-lg font-semibold opacity-75">{sponsor}</span>}
            </h2>
          )}
      {densityRange ? <DensityBadge range={densityRange} variant="header" /> : null}
    </div>
  )
}

// The station page's large title, for the docked sheet at full.
function StationPageTitle({ operator, code }: { operator: string, code: string }) {
  const densityRange = useStationDensity(operator, code)
  const { header } = useStationHeader(operator, code)
  const lines = useStationLines(operator, code, header.lines)
  return (
    <PageTitleBlock
      as="h2"
      tints={lines.map(line => line.colorCode)}
      isLoading={header.isLoading}
      skeleton={{ roundels: 2, lines: 1 }}
      eyebrow={<StationRoundels lines={lines} operator={operator} size="MD" morph="roundels" />}
      title={header.name}
      className={SHEET_PAGE_TITLE_TOP}
    >
      {densityRange && <div data-morph="density"><DensityBadge range={densityRange} variant="header" /></div>}
    </PageTitleBlock>
  )
}
