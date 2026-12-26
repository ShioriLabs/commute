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
  /** Map only: use this station as that end, after the sheet closes. */
  onSelectDeparture?: (end: 'from' | 'to') => void
  onIsolateLine?: (key: string) => void
  /** Float the header in these colours. Undefined keeps it in the sheet. */
  floatingTints?: readonly string[]
  onFloatingHeaderHeight?: (px: number) => void
  /**
   * The route pill that rides up with the sheet and becomes OTW. It gets the height each frame,
   * whether there is a dock, and the open state.
   */
  onFrame?: (heightPx: number, progress: number, dockCentreY: number | null, otwTarget: DockTarget | null) => void
  onDockChange?: (docked: boolean) => void
  otwOpen?: boolean
  onOtwOpenChange?: (open: boolean) => void
  otwTriggerOutside?: boolean
  // Closes the sheet, so the line can be seen.
}

export default function StationSheet({ operator, code, onClose, onDismissStart, onSelectDeparture, onIsolateLine, floatingTints, onFloatingHeaderHeight, onFrame, onDockChange, otwOpen, onOtwOpenChange, otwTriggerOutside }: StationSheetProps) {
  const open = !!(operator && code)

  /** Close from inside, so the exit plays. */
  const animatedCloseRef = useRef<() => void>(() => {})
  const stack = usePaneStack()
  /** useMemo, since StationContent compares props. */
  const handleSelectDeparture = useMemo(() => (onSelectDeparture
    ? (end: 'from' | 'to') => {
        onSelectDeparture(end)
        animatedCloseRef.current()
      }
    : undefined), [onSelectDeparture])

  /** Same here. Close only without a deck; closing under one would collapse the card just pushed. */
  const handleIsolateLine = useMemo(() => (onIsolateLine
    ? (key: string) => {
        onIsolateLine(key)
        if (!stack?.canPush) animatedCloseRef.current()
      }
    : undefined), [onIsolateLine, stack?.canPush])

  // Dock on phones. Jadwal stays on the full page.
  const isDesktop = useIsDesktop()
  const docked = !!floatingTints && !isDesktop
  // The rail is gone, so the header and pills float.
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
      // A rule would cut the tint.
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
              // The header shows the crowding.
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
  /** Set when stacked. `onClose` then closes the whole deck. */
  onBack?: () => void
  /** Floating: shows the crowding, no open-page button. */
  docked?: boolean
}

/** Exported for the pane stack. */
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

/** Longer names wrap to three lines in the card. */
const LONG_NAME_CHARS = 20

/** Roundels over a large name, tinted with the lines' colours. The tint bleeds over SidePane's padding. */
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
        {/* The back button takes this row */}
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
          className="shrink-0 rounded-full flex items-center justify-center w-9 h-9 text-slate-700 hover:bg-paper/60"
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

/** The large title once the sheet is at full. */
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
