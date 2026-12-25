import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import ReportIssueLink from '~/components/report-issue-link'
import { useIsDesktop } from '~/hooks/is-desktop'
import { ArrowsDownUpIcon, CaretDownIcon, MapPinIcon } from '@phosphor-icons/react'
import { buildFarePath } from 'utils/fare-url'
import { FetchError } from 'utils/fetcher'
import { LINE_COLOR_FALLBACK } from '~/components/transit-geometry'
import { useLines } from '~/hooks/use-lines'
import CriteriaBar from './criteria/criteria-bar'
import FareResultCard from './fare-result-card'
import FoldedPairNames, { FoldedPairSettings } from './folded-pair-names'
import StationField from './station-field'
import StationPickerDialog from './station-picker'
import StationSearchList, { type StationListNav } from './station-search-list'
import type { PickableStation } from './pickable-station'
import type { FareQuery } from './use-fare-query'
import { FareResultSkeleton } from '../skeletons'

interface Props {
  query: FareQuery
  // Rendered under the result when a fare is showing. The search sheet uses this
  // for its "open on /fare" link, which is how a route found in the sheet
  // becomes a shareable URL — see utils/fare-url.ts.
  footer?: ReactNode
  /*
   * Journey selection, lifted. Only the map passes these — it draws the chosen
   * journey on the canvas behind this sheet, so the choice has to live where
   * both can see it. See FareResultCard.
   */
  selectedIndex?: number
  onSelectIndex?: (index: number) => void
  /** Open the result on the chosen journey, for a `?j=` link. */
  openOnDetail?: boolean
  /*
   * Whether to draw the Dari/Ke card and its "pick both" hint. The search page
   * turns this off: its selector, criteria attached, replaces the search bar in
   * the sticky header, and it only shows this panel once both ends are set.
   */
  fields?: boolean
  // Replaces the "pick both" hint while the pair is incomplete.
  empty?: ReactNode
}

type End = 'origin' | 'destination'

interface Arming {
  armed: End | null
  text: string
  onText: (value: string) => void
  onArm: (end: End) => void
  onCancel: () => void
  listId: string
  activeOption?: string
  onNavKey: (event: KeyboardEvent<HTMLInputElement>) => void
}

// The Dari/Ke card, its swap control, and the criteria as its bottom row.
// With `arming` (desktop), a field becomes the search input in place instead of raising the picker sheet.
function FareFields({ query, arming, boxRef }: { query: FareQuery, arming?: Arming, boxRef?: RefObject<HTMLDivElement | null> }) {
  const { origin, destination, openPickerFor, handleSwap, criteria, setCriteria } = query
  const field = (label: string, end: End) => (
    <StationField
      label={label}
      station={end === 'origin' ? origin : destination}
      onClick={() => (arming ? arming.onArm(end) : openPickerFor(end))}
      armed={arming?.armed === end}
      query={arming?.text}
      onQueryChange={arming?.onText}
      onCancel={arming?.onCancel}
      listId={arming?.armed === end ? arming.listId : undefined}
      activeOption={arming?.armed === end ? arming.activeOption : undefined}
      onNavKey={arming?.onNavKey}
    />
  )
  return (
    <div ref={boxRef} data-open-twin="fields" className="text-halo mt-4 flex flex-col rounded-xl border-2 border-stone-200/40 divide-y-2 divide-stone-200/60 overflow-hidden">
      <div className="relative flex flex-col divide-y divide-stone-200/60">
        {field('Dari', 'origin')}
        {field('Ke', 'destination')}
        <button
          type="button"
          onClick={handleSwap}
          aria-label="Tukar stasiun asal dan tujuan"
          className="absolute right-2 top-1/2 -translate-y-1/2 z-[1] rounded-full bg-paper border-2 border-stone-200/60 shadow-sm p-3 cursor-pointer"
        >
          <ArrowsDownUpIcon weight="bold" className="w-5 h-5" />
        </button>
      </div>
      <CriteriaBar criteria={criteria} onChange={setCriteria} attached />
    </div>
  )
}

export function PickBothHint() {
  return (
    <div className="mt-8 px-4 flex flex-col items-center gap-2 text-slate-600">
      <MapPinIcon weight="duotone" className="w-10 h-10" />
      <p className="text-center text-sm font-semibold">Pilih stasiun asal dan tujuan untuk melihat perkiraan tarif perjalananmu</p>
    </div>
  )
}

/*
 * The pair once both ends are set, folded so a result shows at the sheet's peek.
 * Origin, then the destination behind a filled arrow in the first ridden line's
 * colour (the line card's direction rows). Names wrap, never truncate. Tap to
 * unfold the card.
 */
function FoldedPair({ query, accent, onOpen, buttonRef }: { query: FareQuery, accent: string, onOpen: () => void, buttonRef?: RefObject<HTMLButtonElement | null> }) {
  const { origin, destination, criteria } = query
  if (!origin || !destination) return null
  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={onOpen}
      data-open-twin="card"
      className="mt-4 w-full flex items-start gap-3 rounded-xl border-2 border-stone-200/40 bg-stone-100/80 px-4 py-3 text-left cursor-pointer"
    >
      <span data-open-twin="pair" className="flex-1 min-w-0">
        <FoldedPairNames from={origin.name} to={destination.name} accent={accent} />
        <FoldedPairSettings criteria={criteria} />
      </span>
      <CaretDownIcon weight="bold" className="mt-1 w-4 h-4 shrink-0 text-slate-500" />
    </button>
  )
}

// The fare query body: the Dari/Ke pair, the swap control, and whichever of
// empty/loading/error/result applies. Shared verbatim by the /fare route and the
// search sheet's route mode, so the two can never drift apart visually.
export default function FarePanel({
  query,
  footer,
  selectedIndex,
  onSelectIndex,
  openOnDetail,
  fields = true,
  empty
}: Props) {
  const {
    origin,
    destination,
    pickerTarget,
    pickerOpen,
    closePicker,
    handleSelect,
    pickableStations,
    aimPickerAt,
    fare,
    error,
    isLoading
  } = query

  // Desktop picks in place: the armed field is the input and the list sits under the card.
  const inline = useIsDesktop()
  const [armed, setArmed] = useState<End | null>(null)
  const [text, setText] = useState('')
  const picking = inline && armed !== null
  const boxRef = useRef<HTMLDivElement>(null)
  const listBoxRef = useRef<HTMLDivElement>(null)
  const listId = useId()
  const navRef = useRef<StationListNav>(null)
  const [activeOption, setActiveOption] = useState<string>()
  // The last pick folds the fields away with the caret in them: the folded pair takes focus instead of <body>.
  const foldedRef = useRef<HTMLButtonElement>(null)
  const wasPicking = useRef(picking)
  useEffect(() => {
    if (wasPicking.current && !picking && (!document.activeElement || document.activeElement === document.body)) foldedRef.current?.focus({ preventScroll: true })
    wasPicking.current = picking
  }, [picking])
  // A press anywhere but the box and its list backs out to the idle card. A press, not blur:
  // picking a row blurs the input first, and backing out then would drop the pick.
  useEffect(() => {
    if (!picking) return
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (boxRef.current?.contains(target) || listBoxRef.current?.contains(target)) return
      setArmed(null)
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [picking])
  const arming: Arming | undefined = inline
    ? {
        armed,
        text,
        onText: setText,
        onArm: (end) => {
          aimPickerAt(end)
          setArmed(end)
          setText('')
        },
        onCancel: () => setArmed(null),
        listId,
        activeOption,
        onNavKey: event => navRef.current?.onKey(event)
      }
    : undefined
  const pickInline = (station: PickableStation) => {
    if (!armed) return
    handleSelect(station, armed)
    // The other end still empty: carry straight on to it. Picking the other end's station swaps (handleSelect).
    const other: End = armed === 'origin' ? 'destination' : 'origin'
    const otherNow = other === 'origin' ? origin : destination
    const otherAfter = otherNow?.id === station.id ? (armed === 'origin' ? origin : destination) : otherNow
    setText('')
    if (!otherAfter) {
      aimPickerAt(other)
      setArmed(other)
    } else {
      setArmed(null)
    }
  }

  const [unfolded, setUnfolded] = useState(false)
  const { line: lookupLine } = useLines()
  const accent = useMemo(() => {
    const journeys = fare?.data ? fare.data.journeys : []
    const board = (journeys[selectedIndex ?? 0] ?? journeys[0])?.steps.find(step => step.type === 'BOARD')
    return (board ? lookupLine(board.line)?.colorCode : undefined) ?? LINE_COLOR_FALLBACK
  }, [fare, selectedIndex, lookupLine])
  const paired = !!(origin && destination)

  return (
    <>
      {fields && (paired && !unfolded
        ? <FoldedPair query={query} accent={accent} onOpen={() => setUnfolded(true)} buttonRef={foldedRef} />
        : (
            <>
              <FareFields query={query} arming={arming} boxRef={boxRef} />
              {paired
                ? (
                    <button
                      type="button"
                      onClick={() => setUnfolded(false)}
                      className="mt-2 w-full flex justify-center text-xs font-bold text-slate-600 cursor-pointer"
                    >
                      Lipat
                    </button>
                  )
                : null}
            </>
          ))}

      {picking
        ? (
            <div ref={listBoxRef} className="mt-3">
              <StationSearchList
                tall
                stations={pickableStations}
                query={text}
                field={armed === 'origin' ? 'from' : 'to'}
                current={armed === 'origin' ? origin : destination}
                onSelect={pickInline}
                nav={navRef}
                listId={listId}
                onActiveChange={setActiveOption}
              />
            </div>
          )
        : null}

      {!picking && fields && (!origin || !destination) ? (empty ?? <PickBothHint />) : null}

      {!picking && isLoading ? <FareResultSkeleton /> : null}

      {!picking && error
        ? (
            <div className="mt-6 p-4 bg-amber-100 text-amber-950 rounded-xl font-semibold">
              {error instanceof FetchError && error.status === 404
                ? 'Rute tidak ditemukan untuk stasiun yang dipilih'
                : 'Gagal memuat tarif, coba lagi nanti'}
            </div>
          )
        : null}

      {!picking && fare?.data
        ? (
            <FareResultCard
              result={fare.data}
              selectedIndex={selectedIndex}
              onSelectIndex={onSelectIndex}
              openOnDetail={openOnDetail}
            />
          )
        : null}
      {!picking && fare?.data ? footer : null}
      {/* A route that wasn't found is worth reporting too. */}
      {!picking && !isLoading && (fare?.data || error)
        ? <ReportIssueLink page={buildFarePath(origin?.id, destination?.id, query.criteria, fare?.data?.journeys[selectedIndex ?? 0]?.key)} className="mt-6 mx-4" />
        : null}

      <StationPickerDialog
        open={pickerOpen && !inline}
        title={pickerTarget === 'origin' ? 'Dari Stasiun' : 'Ke Stasiun'}
        stations={pickableStations}
        selectedId={(pickerTarget === 'origin' ? origin : destination)?.id ?? null}
        onClose={closePicker}
        onSelect={handleSelect}
      />
    </>
  )
}
