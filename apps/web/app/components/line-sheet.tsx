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

// The line tapped on the map, like the station and hub sheets.

interface LineSheetProps {
  /** `operator:code`. Null when closed. */
  lineKey: string | null
  /** Float the header in the line's colour. Undefined keeps it in the sheet. */
  floatingTints?: readonly string[]
  onFloatingHeaderHeight?: (px: number) => void
  onClose: () => void
  onDismissStart?: () => void
  /** Back to the station it was opened from. */
  onBack?: () => void
  /** Bump to close with the exit. Clearing the key skips it. */
  closeSignal?: number
}

export default function LineSheet({ lineKey, onClose, onDismissStart, onBack, closeSignal, floatingTints, onFloatingHeaderHeight }: LineSheetProps) {
  const [operator, code] = lineKey ? lineKey.split(':') : [null, null]
  const open = !!(operator && code)
  const colour = useLineColour(operator, code)

  /** The header gets the animated close; keep it for the signal. */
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
                // Phones only; the desktop card has no page to rise into.
                docked={!!floatingTints && !isDesktop}
                // Play the exit on the way back too.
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
  /** Set when stacked. `onClose` then closes the whole deck. */
  onBack?: () => void
  /** Floating: no open-page button. */
  docked?: boolean
}

/** Exported for the pane stack. */
export function LinePaneHeader({ operator, code, onClose, onBack, docked = false }: LinePaneHeaderProps) {
  const { header } = useLineHeader(operator, code)
  // On desktop, the buttons get their own row.
  const backRow = !docked && !!onBack
  // TJ lines have no page.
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
        {/* Roundel beside the name, as on the line's page. */}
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

/** The large title once the sheet is at full. */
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
      // Start under the back button.
      className={hasBack ? 'pt-[calc(max(2rem,env(safe-area-inset-top))+3rem)]' : SHEET_PAGE_TITLE_TOP}
    >
      {header.operatorName && <span data-morph="operator" className="text-sm font-semibold text-slate-600">{header.operatorName}</span>}
      {header.summary && <p data-morph="summary" className="mt-1 text-sm font-semibold text-slate-700">{header.summary}</p>}
    </PageTitleBlock>
  )
}
