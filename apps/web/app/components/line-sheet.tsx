import { useEffect, useRef } from 'react'
import clsx from 'clsx'
import { ArrowSquareOutIcon, ArrowLeftIcon } from '@phosphor-icons/react'
import DetailSurface from './detail-surface'
import ExitLink from './exit-link'
import LineRoundel from './line-roundel'
import LineContent, { useLineColour, useLineHeader } from './line-content'
import { CompactTitle, PageTitleBlock, SHEET_PAGE_TITLE_TOP } from './page-header'
import SheetCloseButton from './sheet-close-button'
import { useIsDesktop } from '~/hooks/is-desktop'
import { PaneBackButton } from './side-pane'
import { LineStripSkeleton, SheetTitleSkeleton } from './skeletons'

/*
 * The line a rider tapped on the map, as a surface over it.
 *
 * Same shape as the station and hub sheets — DetailSurface handles the sidebar
 * on a wide viewport and the bottom sheet on a phone — so a tapped line reads
 * like every other thing the map opens.
 */

interface LineSheetProps {
  // `operator:code`, the key the map isolates by. Null when nothing is open.
  lineKey: string | null
  // Phone map: float the header over the map, its scrim washed in the line's
  // colour. Undefined keeps the header in the sheet.
  floatingTints?: readonly string[]
  onFloatingHeaderHeight?: (px: number) => void
  onClose: () => void
  onDismissStart?: () => void
  /*
   * Present when this line was opened from a station's line card: shows a back
   * affordance that returns to that station, and `onClose` still means "dismiss
   * the whole thing". Absent when the line was isolated straight from the map,
   * where there is nothing behind it to go back to.
   */
  onBack?: () => void
  /*
   * Ask the sheet to close ITSELF, so it plays its exit rather than vanishing.
   *
   * A line is dismissed from the map more often than from its own X — an
   * empty-space tap, or a route being drawn — and clearing the key from outside
   * flips `open` off, which DetailSurface reports as a close without animating.
   * The map bumps this instead and lets the surface run the same slide-out the
   * button does.
   */
  closeSignal?: number
}

export default function LineSheet({ lineKey, onClose, onDismissStart, onBack, closeSignal, floatingTints, onFloatingHeaderHeight }: LineSheetProps) {
  const [operator, code] = lineKey ? lineKey.split(':') : [null, null]
  const open = !!(operator && code)
  const colour = useLineColour(operator, code)

  // Same capture the station sheet uses for its departure action: the animated
  // close is only handed to the header render prop, so hold onto it.
  const animatedCloseRef = useRef<() => void>(() => {})
  const seenSignal = useRef(closeSignal)
  useEffect(() => {
    if (closeSignal === seenSignal.current) return
    seenSignal.current = closeSignal
    if (open) animatedCloseRef.current()
  }, [closeSignal, open])

  const isDesktop = useIsDesktop()
  return (
    <DetailSurface
      open={open}
      onClose={onClose}
      onDismissStart={onDismissStart}
      ariaLabel="Detail lin"
      floatingHeader={floatingTints ? { tints: floatingTints } : undefined}
      onFloatingHeaderHeight={onFloatingHeaderHeight}
      headerTint={colour ?? undefined}
      pageTitle={floatingTints && operator && code ? <LinePageTitle operator={operator} code={code} hasBack={!!onBack} /> : undefined}
      header={(close) => {
        animatedCloseRef.current = close
        return operator && code
          ? (
              <LinePaneHeader
                operator={operator}
                code={code}
                onClose={close}
                // Phone only: the desktop card floats this header too, but has no compact bar or drag-up page.
                docked={!!floatingTints && !isDesktop}
                // Run the same animated close on the way back, so the line
                // slides out instead of vanishing under the station sheet.
                onBack={onBack && (() => {
                  close()
                  onBack()
                })}
              />
            )
          : null
      }}
    >
      {ready => (ready && operator && code
        ? <div data-sheet-static className="contents"><LineContent operator={operator} code={code} /></div>
        : (
            <div className="max-w-3xl mx-auto px-4 py-6 pb-12">
              <LineStripSkeleton />
            </div>
          ))}
    </DetailSurface>
  )
}

interface LinePaneHeaderProps {
  operator: string
  code: string
  onClose: () => void
  /** Present when this line is a card pushed over another one: shows a back
   * affordance, and `onClose` then means "dismiss the whole deck". */
  onBack?: () => void
  // Phone map's floating header: dragging up is the full view, so no
  // open-full-page button (as on the station and hub sheets).
  docked?: boolean
}

// Exported for the same reason StationPaneHeader is: a line pushed onto the pane
// stack gets this header rather than a near-copy of it.
export function LinePaneHeader({ operator, code, onClose, onBack, docked = false }: LinePaneHeaderProps) {
  const { header } = useLineHeader(operator, code)
  // Desktop stacked: back, open and close on their own row above the title, like the settings pages.
  const backRow = !docked && !!onBack
  // TJ has no line-detail page, so link out only where there is something to link to.
  const exitLink = operator !== 'TJ' && !docked && (
    <ExitLink
      to={`/lines/${operator}/${code}`}
      aria-label="Buka halaman lin lengkap"
      className="rounded-full flex items-center justify-center w-9 h-9 text-slate-700 hover:bg-slate-100"
    >
      <ArrowSquareOutIcon weight="bold" className="w-5 h-5" />
    </ExitLink>
  )
  return (
    <div className="flex flex-col gap-3">
      {backRow && (
        <div className="flex items-center gap-2">
          <PaneBackButton onClick={onBack} />
          <div className="flex-1" />
          {exitLink}
          <SheetCloseButton onClick={onClose} label="Tutup detail lin" />
        </div>
      )}
      <div className={clsx('relative flex justify-between gap-3', docked ? 'items-start' : 'items-center')}>
        {onBack && docked && (
          <button
            type="button"
            onClick={onBack}
            aria-label="Kembali"
            className="floating-header-lead floating-header-back shrink-0 -ml-2 rounded-full flex items-center justify-center w-9 h-9 text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <ArrowLeftIcon weight="bold" className="w-5 h-5" />
          </button>
        )}
        {/* Roundel beside the name with the operator under it, the way the line's
          own page heads itself — a line reads the same whichever surface it is
          opened in. A station stacks its roundels ABOVE its name instead, but a
          station has several and a line has one. */}
        <div className="floating-header-lead flex-1 min-w-0">
          {header.isLoading
            ? (
                <SheetTitleSkeleton beside roundels={1} lines={1} />
              )
            : (
                <div className="flex items-start gap-2 min-w-0">
                  {header.colorCode && (
                    <span data-morph="roundel" className="flex shrink-0">
                      <LineRoundel
                        code={header.lineCode ?? code}
                        color={header.colorCode as `#${string}`}
                        operator={header.operator ?? operator}
                      />
                    </span>
                  )}
                  <div className="flex flex-col items-start min-w-0">
                    <h2 data-morph="name" data-morph-text className="floating-name-ink font-bold text-xl truncate">{header.name}</h2>
                    {header.operatorName && (
                      <span data-morph="operator" className="text-sm font-semibold text-gray-600 truncate">{header.operatorName}</span>
                    )}
                  </div>
                </div>
              )}
        </div>
        {!backRow && exitLink}
        {docked && (
          <CompactTitle
            tints={header.colorCode ? [header.colorCode] : []}
            title={header.name}
            extra={header.colorCode && (
              <LineRoundel size="SM" code={header.lineCode ?? code} color={header.colorCode as `#${string}`} operator={header.operator ?? operator} />
            )}
            className={clsx('floating-header-compact absolute top-0 right-14', onBack ? 'left-12' : 'left-2')}
          />
        )}
        {!backRow && <SheetCloseButton docked={docked} onClick={onClose} label="Tutup detail lin" />}
      </div>
      {header.summary && (
        <p data-morph="summary" className="floating-header-lead text-sm font-semibold text-slate-700">{header.summary}</p>
      )}
    </div>
  )
}

// The line page's large title, for the floating sheet at full.
function LinePageTitle({ operator, code, hasBack }: { operator: string, code: string, hasBack: boolean }) {
  const { header } = useLineHeader(operator, code)
  const roundel = header.colorCode && (
    <span data-morph="roundel" className="flex self-start">
      <LineRoundel code={header.lineCode ?? code} color={header.colorCode as `#${string}`} operator={header.operator ?? operator} />
    </span>
  )
  return (
    <PageTitleBlock
      as="h2"
      tints={header.colorCode ? [header.colorCode] : []}
      isLoading={header.isLoading}
      skeleton={{ roundels: 1, lines: 2 }}
      eyebrow={roundel}
      title={header.name}
      // The back button keeps the bar's row, so the eyebrow starts under it.
      className={hasBack ? 'pt-[calc(max(2rem,env(safe-area-inset-top))+3rem)]' : SHEET_PAGE_TITLE_TOP}
    >
      {header.operatorName && <span data-morph="operator" className="text-sm font-semibold text-slate-600">{header.operatorName}</span>}
      {header.summary && <p data-morph="summary" className="mt-1 text-sm font-semibold text-slate-700">{header.summary}</p>}
    </PageTitleBlock>
  )
}
