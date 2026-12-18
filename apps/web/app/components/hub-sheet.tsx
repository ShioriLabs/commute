import { useEffect, useMemo, useRef } from 'react'
import { ArrowSquareOutIcon } from '@phosphor-icons/react'
import clsx from 'clsx'
import { HUB_KIND_LABEL } from '@commute/constants'
import type { Hub } from '@commute/schemas'
import DetailSurface from './detail-surface'
import type { DockTarget } from './bottom-sheet'
import StationActions from './station-actions'
import { useIsDesktop } from '~/hooks/is-desktop'
import ExitLink from './exit-link'
import HubContent, { HubPlaceContent, useHub } from './hub-content'
import { JadwalLink, useStationDensity } from './station-content'
import DensityBadge from './density-badge'
import { HubCompactExtra, HubMemberSummary, HubPlaceTitle, type HubSelection, useHubSelection } from './hub-switcher'
import { usePaneStack } from './pane-stack/context'
import { isPlaceHub } from '~/utils/hub-members'
import { useLines } from '~/hooks/use-lines'
import { sortLineKeysForDisplay } from '~/utils/lines'
import { CompactTitle, PageTitleBlock, SHEET_PAGE_TITLE_TOP } from './page-header'
import SheetCloseButton from './sheet-close-button'
import { SheetTitleSkeleton } from './skeletons'

interface HubSheetProps {
  slug: string | null
  /** Station id to open on: the Arah dot the rider tapped on the map. */
  initialMemberId?: string | null
  onClose: () => void
  onDismissStart?: () => void
  // Map-only, as on StationSheet: a place hub's body IS a station's content, so
  // its "Petunjuk Arah" and line-isolate actions behave exactly like there. The
  // map has no selectedStation while a hub is open, so the departure action is
  // told which member it is for.
  onSelectDeparture?: (stationId: string, end: 'from' | 'to') => void
  onIsolateLine?: (key: string) => void
  // Phone map: float the header over the map, as StationSheet does. The tint
  // is the hub's own to work out (it follows the selected side), so this only
  // says whether to float.
  floating?: boolean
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
}

export default function HubSheet({ slug, initialMemberId, onClose, onDismissStart, onSelectDeparture, onIsolateLine, floating, onFloatingHeaderHeight, onFrame, onDockChange, otwOpen, onOtwOpenChange, otwTriggerOutside }: HubSheetProps) {
  const open = !!slug
  const { hub } = useHub(slug)
  const place = hub && isPlaceHub(hub.kind) ? hub : null
  // Lives here, not in the header or body: the DetailSurface renders them as
  // two separate trees, and both must show the same member.
  const selection = useHubSelection(place, initialMemberId)

  /*
   * The scrim's colours: the lines of the side being shown, so switching Arah
   * or operator re-tints it the way picking a station does. A plain hub (a
   * member list, nothing selected) is all its members' lines.
   */
  const { lines: resolveLines } = useLines()
  const tints = useMemo(() => {
    const members = selection ? [selection.member] : hub?.members ?? []
    return members.flatMap(member =>
      resolveLines(sortLineKeysForDisplay(member.lines, member.operator)).map(line => line.colorCode))
  }, [selection, hub, resolveLines])

  // Same reasoning as StationSheet: the surface unmounts the instant `open`
  // flips, so the departure action has to drive the animated close itself.
  const animatedCloseRef = useRef<() => void>(() => {})
  const stack = usePaneStack()
  const memberId = selection?.member.id
  const handleSelectDeparture = useMemo(() => (onSelectDeparture && memberId
    ? (end: 'from' | 'to') => {
        onSelectDeparture(memberId, end)
        animatedCloseRef.current()
      }
    : undefined), [onSelectDeparture, memberId])
  const handleIsolateLine = useMemo(() => (onIsolateLine
    ? (key: string) => {
        onIsolateLine(key)
        if (!stack?.canPush) animatedCloseRef.current()
      }
    : undefined), [onIsolateLine, stack?.canPush])

  // Same docking as StationSheet, for the side being shown. A plain hub (a
  // member list) has no one station to act on, so nothing docks.
  const isDesktop = useIsDesktop()
  const pageMode = !!floating && !isDesktop
  const docked = pageMode && !!selection
  // A plain member-list hub has no dock: the map's pill stays put for it.
  useEffect(() => {
    onDockChange?.(docked && open)
  }, [docked, open, onDockChange])

  return (
    <DetailSurface
      open={open}
      onClose={onClose}
      onDismissStart={onDismissStart}
      ariaLabel="Detail stasiun terintegrasi"
      onFrame={onFrame}
      floatingHeader={floating ? { tints } : undefined}
      dock={docked && selection
        ? (
            <StationActions
              variant="dock"
              stationId={selection.member.id}
              onSelectDeparture={handleSelectDeparture}
              extra={<JadwalLink operator={selection.member.id.slice(0, selection.member.id.indexOf('-'))} code={selection.member.id.slice(selection.member.id.indexOf('-') + 1)} docked />}
              {...(otwTriggerOutside ? { otwOpen: !!otwOpen, onOtwOpenChange, hideTrigger: true } : {})}
            />
          )
        : undefined}
      onFloatingHeaderHeight={onFloatingHeaderHeight}
      pageTitle={pageMode ? <HubPageTitle hub={hub} selection={selection} tints={tints} /> : undefined}
      header={(close) => {
        animatedCloseRef.current = close
        return slug
          ? <SheetHeader slug={slug} hub={hub} selection={selection} onClose={close} docked={docked} pageMode={pageMode} tints={tints} />
          : null
      }}
    >
      {(ready) => {
        if (!ready || !hub) {
          return (
            <div className="px-4 pt-4 flex flex-col gap-2 max-w-3xl mx-auto">
              <div className="animate-pulse w-full h-32 bg-slate-200 rounded-lg" />
            </div>
          )
        }
        if (selection) {
          return (
            <HubPlaceContent
              selection={selection}
              onSelectDeparture={handleSelectDeparture}
              onIsolateLine={handleIsolateLine}
              dockedActions={docked}
            />
          )
        }
        return <HubContent hub={hub} />
      }}
    </DetailSurface>
  )
}

function SheetHeader({ slug, hub, selection, onClose, docked, pageMode, tints }: {
  slug: string
  hub: Hub | null
  selection: HubSelection | null
  onClose: () => void
  // As on StationPaneHeader: in the floating header it carries the shown side's
  // crowd forecast (the content drops its copy) and no open-page button.
  docked?: boolean
  // Rises into the hub page: fades for the page title at full.
  pageMode?: boolean
  tints: readonly string[]
}) {
  const densityRange = useStationDensity(selection?.member.operator ?? null, selection?.member.code ?? null)
  // The full page opens on the same side the sheet is showing.
  const fullPage = selection ? `/hubs/${slug}?m=${encodeURIComponent(selection.member.id)}` : `/hubs/${slug}`
  return (
    <div className="flex flex-col gap-3">
      <div className={clsx('relative flex justify-between gap-3', pageMode ? 'items-start' : 'items-center')}>
        <div className="floating-header-lead flex-1 min-w-0">
          {!hub
            ? (
                <SheetTitleSkeleton lines={1} />
              )
            : selection
              ? <div data-morph="name"><HubPlaceTitle hub={hub} selection={selection} as="h2" /></div>
              : (
                  <>
                    <h2 data-morph="name" data-morph-text className="floating-name-ink font-bold text-xl truncate">{hub.name}</h2>
                    <span data-morph="kind" className="block text-sm font-semibold text-gray-600">{HUB_KIND_LABEL[hub.kind]}</span>
                  </>
                )}
        </div>
        {/* Not in the phone map's floating header: dragging the sheet up
            already becomes the page there. */}
        {pageMode
          ? null
          : (
              <ExitLink
                to={fullPage}
                aria-label="Buka halaman stasiun terintegrasi lengkap"
                className="rounded-full flex items-center justify-center w-9 h-9 shrink-0 text-slate-700 hover:bg-slate-100"
              >
                <ArrowSquareOutIcon weight="bold" className="w-5 h-5" />
              </ExitLink>
            )}
        {pageMode && (
          <CompactTitle tints={tints} title={hub?.name ?? null} extra={<HubCompactExtra hub={hub} selection={selection} />} className="floating-header-compact absolute top-0 left-2 right-14" />
        )}
        <SheetCloseButton docked={pageMode} onClick={onClose} label="Tutup detail stasiun terintegrasi" />
      </div>
      {selection && (
        <div className="floating-header-lead flex flex-col gap-3">
          <div data-morph="summary"><HubMemberSummary selection={selection} /></div>
          {docked && densityRange ? <div data-morph="density"><DensityBadge range={densityRange} variant="header" /></div> : null}
        </div>
      )}
    </div>
  )
}

// The hub page's large title, for the floating sheet at full.
function HubPageTitle({ hub, selection, tints }: { hub: Hub | null, selection: HubSelection | null, tints: readonly string[] }) {
  const densityRange = useStationDensity(selection?.member.operator ?? null, selection?.member.code ?? null)
  return (
    <PageTitleBlock
      as="h2"
      tints={tints}
      isLoading={!hub}
      skeleton={{ lines: 1 }}
      title={hub?.name ?? null}
      titleSlot={hub && selection ? <HubPlaceTitle hub={hub} selection={selection} as="h2" /> : undefined}
      className={SHEET_PAGE_TITLE_TOP}
    >
      {hub && !selection && <span data-morph="kind" className="text-sm font-semibold text-slate-600">{HUB_KIND_LABEL[hub.kind]}</span>}
      {selection && <div data-morph="summary"><HubMemberSummary selection={selection} /></div>}
      {selection && densityRange && <div data-morph="density"><DensityBadge range={densityRange} variant="header" /></div>}
    </PageTitleBlock>
  )
}
