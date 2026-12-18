import { useContext } from 'react'
import { XIcon } from '@phosphor-icons/react'
import SidePane, { PaneBackButton, RailYieldedContext } from '../side-pane'
import StationContent, { StationPillActions, useStationHeader } from '../station-content'
import { useStationLines } from '../station-roundels'
import { StationPaneHeader } from '../station-sheet'
import TimetableContent from '../timetable-content'
import LineContent, { useLineColour } from '../line-content'
import { LinePaneHeader } from '../line-sheet'
import { useDeckSlot } from './context'
import type { PaneDescriptor } from './model'
import { SheetTitleSkeleton } from '../skeletons'

interface PaneCardProps {
  pane: PaneDescriptor
  /** Fires once this card's exit animation has landed. The provider drops the
   * entry here — never by flipping `open`, which would unmount the card
   * instantly and skip the animation entirely. */
  onClose: () => void
}

/**
 * One pushed card. Renders the same content components the standalone routes
 * do, so a stacked timetable and `/stations/:op/:code/timetable` are the same
 * view in two frames.
 *
 * `open` is hardcoded true for the card's whole lifetime: the deck drives exits
 * through the animated close it registers with the slot, and the entry is
 * removed only once `onClose` reports the exit finished.
 */
export default function PaneCard(props: PaneCardProps) {
  return props.pane.kind === 'line' ? <LinePaneCard {...props} /> : <StationPaneCard {...props} />
}

// Stacked cards float like the base card: the aura takes the line's colour, or the station's lines'.
function LinePaneCard(props: PaneCardProps) {
  const lineColour = useLineColour(props.pane.operator, props.pane.code)
  return <PaneFrame {...props} lineColour={lineColour} tints={lineColour ? [lineColour] : []} />
}

function StationPaneCard(props: PaneCardProps) {
  const { header } = useStationHeader(props.pane.operator, props.pane.code)
  const lines = useStationLines(props.pane.operator, props.pane.code, header.lines)
  return <PaneFrame {...props} lineColour={null} tints={lines.map(line => line.colorCode)} />
}

function PaneFrame({ pane, onClose, lineColour, tints }: PaneCardProps & { lineColour: string | null, tints: string[] }) {
  const slot = useDeckSlot()
  const floating = useContext(RailYieldedContext)

  return (
    <SidePane
      open
      onClose={onClose}
      ariaLabel={PANE_LABEL[pane.kind]}
      headerTint={lineColour ?? undefined}
      floatingHeader={{ tints }}
      dock={floating && pane.kind === 'station'
        ? <StationPillActions operator={pane.operator} code={pane.code} stationId={`${pane.operator}-${pane.code}`} />
        : undefined}
      // The station header's tint fades into the body; a rule would cut it.
      headerDivider={pane.kind !== 'station'}
      header={() => {
        if (pane.kind === 'timetable') {
          return (
            <TimetablePaneHeader
              operator={pane.operator}
              code={pane.code}
              onBack={slot.onBack}
              onCloseAll={slot.onCloseAll}
            />
          )
        }
        if (pane.kind === 'line') {
          return (
            <LinePaneHeader
              operator={pane.operator}
              code={pane.code}
              onBack={slot.onBack}
              onClose={slot.onCloseAll ?? onClose}
            />
          )
        }
        return (
          <StationPaneHeader
            operator={pane.operator}
            code={pane.code}
            onBack={slot.onBack}
            onClose={slot.onCloseAll ?? onClose}
          />
        )
      }}
    >
      {ready => (ready
        ? <PaneBody pane={pane} actionsElsewhere={floating} />
        : (
            <div className="px-4 pt-4 flex flex-col gap-2 max-w-3xl mx-auto">
              <div className="animate-pulse w-full h-32 bg-slate-200 rounded-lg" />
            </div>
          ))}
    </SidePane>
  )
}

const PANE_LABEL: Record<PaneDescriptor['kind'], string> = {
  station: 'Detail stasiun',
  timetable: 'Jadwal lengkap',
  line: 'Detail lin'
}

function PaneBody({ pane, actionsElsewhere }: { pane: PaneDescriptor, actionsElsewhere: boolean }) {
  if (pane.kind === 'line') {
    return <LineContent operator={pane.operator} code={pane.code} />
  }
  if (pane.kind === 'timetable') {
    return (
      // The direction tabs stick below the standalone page's 6rem header; nothing sits above them in a card.
      <div style={{ '--timetable-sticky-top': '0px' } as React.CSSProperties}>
        <TimetableContent operator={pane.operator} code={pane.code} />
      </div>
    )
  }
  // Same header as the base card (StationPaneHeader), so the same body flags.
  return <StationContent operator={pane.operator} code={pane.code} densityInHeader pillActions actionsElsewhere={actionsElsewhere} />
}

interface TimetablePaneHeaderProps {
  operator: string
  code: string
  onBack?: () => void
  onCloseAll?: () => void
}

// Mirrors the standalone page's header (name over a "Jadwal Lengkap" label), at
// card scale. No "open full page" affordance: the pushed timetable's URL is
// already the one in the address bar.
function TimetablePaneHeader({ operator, code, onBack, onCloseAll }: TimetablePaneHeaderProps) {
  const { header } = useStationHeader(operator, code)
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        {onBack && <PaneBackButton onClick={onBack} />}
        <div className="flex-1" />
        {onCloseAll && (
          <button
            type="button"
            onClick={onCloseAll}
            aria-label="Tutup detail stasiun"
            className="rounded-full flex items-center justify-center w-9 h-9 text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <XIcon weight="bold" className="w-5 h-5" />
          </button>
        )}
      </div>
      <div className="min-w-0 flex flex-col">
        {header.isLoading
          ? (
              <SheetTitleSkeleton lines={1} />
            )
          : (
              <>
                <h2 className="font-bold text-xl truncate">{header.name}</h2>
                <span className="text-sm font-semibold text-gray-600">Jadwal Lengkap</span>
              </>
            )}
      </div>
    </div>
  )
}
