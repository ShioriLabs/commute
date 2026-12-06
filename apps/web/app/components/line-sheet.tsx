import { useEffect, useRef } from 'react'
import { XIcon, ArrowSquareOutIcon, ArrowLeftIcon } from '@phosphor-icons/react'
import DetailSurface from './detail-surface'
import ExitLink from './exit-link'
import LineRoundel from './line-roundel'
import LineContent, { useLineColour, useLineHeader } from './line-content'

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

  return (
    <DetailSurface
      open={open}
      onClose={onClose}
      onDismissStart={onDismissStart}
      ariaLabel="Detail lin"
      floatingHeader={floatingTints ? { tints: floatingTints } : undefined}
      onFloatingHeaderHeight={onFloatingHeaderHeight}
      headerTint={colour ?? undefined}
      header={(close) => {
        animatedCloseRef.current = close
        return operator && code
          ? (
              <LinePaneHeader
                operator={operator}
                code={code}
                onClose={close}
                docked={!!floatingTints}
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
        ? <LineContent operator={operator} code={code} />
        : (
            <div className="px-4 pt-4 flex flex-col gap-2 max-w-3xl mx-auto">
              <div className="animate-pulse w-full h-32 bg-slate-200 rounded-lg" />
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
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label="Kembali"
            className="floating-header-lead shrink-0 -ml-2 rounded-full flex items-center justify-center w-9 h-9 text-slate-700 hover:bg-slate-100 cursor-pointer"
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
                <div className="animate-pulse w-48 h-6 bg-slate-200 rounded-lg" />
              )
            : (
                <div className="flex items-start gap-2 min-w-0">
                  {header.colorCode && (
                    <LineRoundel
                      code={header.lineCode ?? code}
                      color={header.colorCode as `#${string}`}
                      operator={header.operator ?? operator}
                    />
                  )}
                  <div className="flex flex-col items-start min-w-0">
                    <h2 className="floating-name-ink font-bold text-xl truncate">{header.name}</h2>
                    {header.operatorName && (
                      <span className="text-sm font-semibold text-gray-600 truncate">{header.operatorName}</span>
                    )}
                  </div>
                </div>
              )}
        </div>
        {/*
        TJ has no line-detail page, so the same rule the line cards use applies
        here: link out only where there is something to link to.
      */}
        {operator !== 'TJ' && !docked && (
          <ExitLink
            to={`/lines/${operator}/${code}`}
            aria-label="Buka halaman lin lengkap"
            className="rounded-full flex items-center justify-center w-9 h-9 text-slate-700 hover:bg-slate-100"
          >
            <ArrowSquareOutIcon weight="bold" className="w-5 h-5" />
          </ExitLink>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup detail lin"
          className="rounded-full flex items-center justify-center w-9 h-9 text-slate-700 hover:bg-slate-100 cursor-pointer"
        >
          <XIcon weight="bold" className="w-5 h-5" />
        </button>
      </div>
      {header.summary && (
        <p className="floating-header-lead text-sm font-semibold text-slate-700">{header.summary}</p>
      )}
    </div>
  )
}
