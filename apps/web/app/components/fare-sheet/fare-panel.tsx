import { useMemo, useState, type ReactNode } from 'react'
import { ArrowCircleRightIcon, ArrowsDownUpIcon, CaretDownIcon, ClockIcon, MapPinIcon } from '@phosphor-icons/react'
import { FetchError } from 'utils/fetcher'
import { formatDepartureLabel } from 'utils/departure-time'
import { LINE_COLOR_FALLBACK } from '~/components/transit-geometry'
import { useLines } from '~/hooks/use-lines'
import { journeysOf } from './journeys'
import { MODES_LABELS, PAYMENT_METHOD_SHORT_LABELS, WALKING_SHORT_LABELS } from './criteria/labels'
import CriteriaBar from './criteria/criteria-bar'
import FareResultCard from './fare-result-card'
import StationField from './station-field'
import StationPickerDialog from './station-picker'
import type { FareQuery } from './use-fare-query'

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
   * turns this off: its selector replaces the search bar in the sticky header,
   * and it only shows this panel once both ends are set.
   */
  fields?: boolean
  // Replaces the "pick both" hint while the pair is incomplete.
  empty?: ReactNode
}

// The Dari/Ke card, its swap control, and the criteria as its bottom row.
function FareFields({ query }: { query: FareQuery }) {
  const { origin, destination, openPickerFor, handleSwap, criteria, setCriteria } = query
  return (
    <div className="mt-4 flex flex-col rounded-xl border-2 border-stone-200/40 divide-y-2 divide-stone-200/60 overflow-hidden">
      <div className="relative flex flex-col divide-y divide-stone-200/60">
        <StationField label="Dari" station={origin} onClick={() => openPickerFor('origin')} />
        <StationField label="Ke" station={destination} onClick={() => openPickerFor('destination')} />
        <button
          type="button"
          onClick={handleSwap}
          aria-label="Tukar stasiun asal dan tujuan"
          className="absolute right-2 top-1/2 -translate-y-1/2 z-[1] rounded-full bg-white border-2 border-stone-200/60 shadow-sm p-3 cursor-pointer"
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
    <div className="mt-8 px-4 flex flex-col items-center gap-2 text-slate-400">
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
function FoldedPair({ query, accent, onOpen }: { query: FareQuery, accent: string, onOpen: () => void }) {
  const { origin, destination, criteria } = query
  if (!origin || !destination) return null
  const settings = [
    PAYMENT_METHOD_SHORT_LABELS[criteria.paymentMethod],
    criteria.modes === 'all' ? null : MODES_LABELS[criteria.modes],
    criteria.walking === 'AVERAGE' ? null : `Jalan ${WALKING_SHORT_LABELS[criteria.walking].toLowerCase()}`
  ].filter(Boolean).join(' · ')
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Ubah rute: ${origin.name} ke ${destination.name}`}
      className="mt-4 w-full flex items-start gap-3 rounded-xl border-2 border-stone-200/40 bg-stone-100/80 px-4 py-3 text-left cursor-pointer"
    >
      <span className="flex-1 min-w-0">
        <span className="block font-bold leading-snug text-pretty">{origin.name}</span>
        <span className="flex items-start gap-1.5 font-bold leading-snug">
          <span className="h-lh flex items-center shrink-0">
            <ArrowCircleRightIcon weight="fill" aria-hidden className="w-5 h-5" style={{ color: accent }} />
          </span>
          <span className="min-w-0 text-pretty">{destination.name}</span>
        </span>
        <span className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-slate-500">
          {settings}
          <span className="text-slate-300">·</span>
          <ClockIcon weight="bold" className="w-3.5 h-3.5 shrink-0" />
          <span className="whitespace-nowrap">{formatDepartureLabel(criteria.fareTime)}</span>
        </span>
      </span>
      <CaretDownIcon weight="bold" className="mt-1 w-4 h-4 shrink-0 text-slate-400" />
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
    criteria,
    setCriteria,
    fare,
    error,
    isLoading
  } = query

  const [unfolded, setUnfolded] = useState(false)
  const { line: lookupLine } = useLines()
  const accent = useMemo(() => {
    const journeys = fare?.data ? journeysOf(fare.data) : []
    const ride = (journeys[selectedIndex ?? 0] ?? journeys[0])?.legs.find(leg => leg.type === 'RIDE')
    return (ride?.type === 'RIDE' ? lookupLine(ride.line)?.colorCode : undefined) ?? LINE_COLOR_FALLBACK
  }, [fare, selectedIndex, lookupLine])
  const paired = !!(origin && destination)

  return (
    <>
      {!fields
        ? <CriteriaBar criteria={criteria} onChange={setCriteria} />
        : paired && !unfolded
          ? <FoldedPair query={query} accent={accent} onOpen={() => setUnfolded(true)} />
          : (
              <>
                <FareFields query={query} />
                {paired
                  ? (
                      <button
                        type="button"
                        onClick={() => setUnfolded(false)}
                        className="mt-2 w-full flex justify-center text-xs font-bold text-slate-500 cursor-pointer"
                      >
                        Lipat
                      </button>
                    )
                  : null}
              </>
            )}

      {fields && (!origin || !destination) ? (empty ?? <PickBothHint />) : null}

      {/*
        * Traces the plate that is about to land: route bar, fare figure and
        * marker, meta line. One plate even though several may arrive — the
        * panel cannot know how many until the answer does, and
        * guessing three then landing one flashes worse than growing from one.
        */}
      {isLoading
        ? (
            <div className="mt-6 animate-pulse">
              <div className="rounded-sm bg-stone-100/60 px-4 py-4">
                <div className="h-7 bg-slate-200 rounded-sm" />
                <div className="mt-3 flex items-center gap-2">
                  <div className="h-5 w-24 bg-slate-200 rounded" />
                  <div className="h-3 w-20 bg-slate-200 rounded" />
                </div>
                <div className="mt-1.5 h-3 w-40 bg-slate-200 rounded" />
              </div>
              <div className="px-4">
                <div className="mt-6 h-4 w-48 bg-slate-200 rounded" />
                <div className="mt-2 h-4 w-32 bg-slate-200 rounded" />
              </div>
            </div>
          )
        : null}

      {error
        ? (
            <div className="mt-6 p-4 bg-amber-100 text-amber-950 rounded-xl font-semibold">
              {error instanceof FetchError && error.status === 404
                ? 'Rute tidak ditemukan untuk stasiun yang dipilih'
                : 'Gagal memuat tarif, coba lagi nanti'}
            </div>
          )
        : null}

      {fare?.data
        ? (
            <FareResultCard
              result={fare.data}
              selectedIndex={selectedIndex}
              onSelectIndex={onSelectIndex}
              openOnDetail={openOnDetail}
            />
          )
        : null}
      {fare?.data ? footer : null}

      <StationPickerDialog
        open={pickerOpen}
        title={pickerTarget === 'origin' ? 'Dari Stasiun' : 'Ke Stasiun'}
        stations={pickableStations}
        selectedId={(pickerTarget === 'origin' ? origin : destination)?.id ?? null}
        onClose={closePicker}
        onSelect={handleSelect}
      />
    </>
  )
}
