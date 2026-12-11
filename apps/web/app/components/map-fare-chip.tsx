import { useLayoutEffect, useRef, type CSSProperties, type Ref } from 'react'
import { CaretUpIcon, XIcon } from '@phosphor-icons/react'
import clsx from 'clsx'
import type { FareJourney, FareResultRideLeg } from '@commute/schemas'
import { formatClock, formatDuration, formatRupiah } from 'utils/format'
import { lineScrim } from 'utils/oklch'
import { useClock } from '~/hooks/clock'
import { LINE_COLOR_FALLBACK } from './transit-geometry'
import type { PickableStation } from './fare-sheet/pickable-station'
import FoldedPairNames from './fare-sheet/folded-pair-names'
import { RideChain, useLegLines } from './fare-sheet/journey-chain'
import { estimatedDurationOf } from './fare-sheet/journeys'

export interface ChipRect { x: number, y: number, w: number, h: number }
// Where the chip's card and its folded pair sit on screen, for the sheet's open morph.
export interface ChipRects { card: ChipRect, pair: ChipRect }

interface BodyProps {
  endpoints: { from: PickableStation | null, to: PickableStation | null }
  journey: FareJourney | null
  hasError: boolean
  isLoading: boolean
  onOpen?: () => void
  onClear?: () => void
  pairRef?: Ref<HTMLSpanElement>
  // The ghost draws the names itself, so they can travel on their own.
  hidePair?: boolean
}

function useAccent(journey: FareJourney | null) {
  const legLines = useLegLines()
  const rides = journey?.legs.filter((leg): leg is FareResultRideLeg => leg.type === 'RIDE') ?? []
  const tints = rides.map(ride => legLines(ride)[0]?.color ?? LINE_COLOR_FALLBACK)
  return { rides, tints, accent: tints[0] ?? '#F55875' }
}

function ChipBody({ endpoints, journey, hasError, isLoading, onOpen, onClear, pairRef, hidePair = false }: BodyProps) {
  const now = useClock()
  const { rides, tints, accent } = useAccent(journey)
  const boardsAt = rides.find(leg => leg.departureAt)?.departureAt
  const minutesAway = boardsAt ? Math.floor((Date.parse(boardsAt) - now) / 60000) : null
  const live = minutesAway !== null && minutesAway < 60
  const lead = boardsAt
    ? (minutesAway! <= 0 ? 'Sekarang' : live ? `${minutesAway} mnt lagi` : formatClock(boardsAt))
    : 'Tanpa jadwal'
  const duration = journey && (boardsAt && journey.arrivalAt ? formatDuration(boardsAt, journey.arrivalAt) : estimatedDurationOf(journey))
  const times = boardsAt && journey?.arrivalAt ? `${formatClock(boardsAt)} → ${formatClock(journey.arrivalAt)}` : null
  const unavailable = hasError || (!isLoading && journey?.totalFare == null)

  return (
    <>
      <div aria-hidden className="h-1.5" style={{ background: lineScrim(tints.length ? tints : [accent]) }} />
      <div className="px-4 pt-2 pb-3 flex flex-col gap-2">
        <div className="flex items-start gap-2">
          <button type="button" onClick={onOpen} aria-label="Lihat rute" className="flex-1 min-w-0 pt-1 text-left cursor-pointer">
            {/* Held at two lines while the names resolve, so nothing below jumps. */}
            {endpoints.from && endpoints.to
              ? (
                  <span ref={pairRef} className={clsx('block', hidePair && 'invisible')}>
                    <FoldedPairNames from={endpoints.from.name} to={endpoints.to.name} accent={accent} />
                  </span>
                )
              : <span className="block h-12 w-40 animate-pulse rounded-lg bg-slate-200" />}
          </button>
          <button
            type="button"
            onClick={onClear}
            aria-label="Hapus rute dari peta"
            className="rounded-full flex items-center justify-center w-9 h-9 text-slate-600 hover:bg-slate-100 cursor-pointer shrink-0 transition-[background-color,transform] duration-150 ease active:scale-95"
          >
            <XIcon weight="bold" className="w-4 h-4" />
          </button>
        </div>

        <button type="button" onClick={onOpen} tabIndex={-1} aria-hidden className="flex items-end gap-3 text-left cursor-pointer">
          {isLoading
            ? <span className="h-12 w-full animate-pulse rounded-lg bg-slate-200" />
            : unavailable
              ? <span className="text-sm text-slate-500">Tarif tidak tersedia</span>
              : (
                  <>
                    <span className="flex-1 min-w-0">
                      <span className={clsx('block text-2xl font-bold tabular-nums leading-tight', live && 'text-emerald-700')}>{lead}</span>
                      <span className="block text-sm font-semibold text-slate-500 tabular-nums truncate">
                        {[times, duration].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    {journey && (
                      <span className="shrink-0 flex flex-col items-end gap-1">
                        <RideChain journey={journey} />
                        <span className="text-sm font-bold text-slate-700">{formatRupiah(journey.totalFare!)}</span>
                      </span>
                    )}
                  </>
                )}
        </button>

        <button
          type="button"
          onClick={onOpen}
          className="mt-1 rounded-full bg-stone-100 py-2.5 flex items-center justify-center gap-1.5 text-sm font-bold text-slate-700 cursor-pointer transition-transform duration-150 ease-out active:scale-[0.99]"
        >
          <CaretUpIcon weight="bold" aria-hidden className="w-4 h-4" />
          Lihat rute
        </button>
      </div>
    </>
  )
}

interface MapFareChipProps extends Omit<BodyProps, 'onOpen' | 'pairRef' | 'hidePair'> {
  onOpen: (rects: ChipRects | null) => void
  onClear: () => void
  // The card's height, for the corner buttons above it and the camera's bottom inset.
  onHeight?: (px: number) => void
  // Back from the sheet's close morph: the ghost already stands where this lands.
  instant?: boolean
}

const rectOf = (node: Element): ChipRect => {
  const box = node.getBoundingClientRect()
  return { x: box.left, y: box.top, w: box.width, h: box.height }
}

/*
 * The drawn route on phones while the fare sheet is closed: the OTW sheet's
 * folded pair and option-row summary as one card. The only way back into the
 * sheet, so the whole card opens it; the X is a sibling.
 */
export default function MapFareChip({ onOpen, onHeight, instant = false, ...body }: MapFareChipProps) {
  const ref = useRef<HTMLDivElement>(null)
  const pairRef = useRef<HTMLSpanElement>(null)
  const onHeightRef = useRef(onHeight)
  onHeightRef.current = onHeight

  useLayoutEffect(() => {
    const node = ref.current
    if (!node) return
    const observer = new ResizeObserver(() => onHeightRef.current?.(node.offsetHeight))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const open = () => onOpen(ref.current && pairRef.current ? { card: rectOf(ref.current), pair: rectOf(pairRef.current) } : null)

  return (
    <div
      ref={ref}
      className={clsx('absolute inset-x-3 bottom-3 z-map-chrome rounded-3xl bg-white shadow-xl overflow-hidden', !instant && 'map-chrome-enter')}
    >
      <ChipBody {...body} onOpen={open} pairRef={pairRef} />
    </div>
  )
}

const lerp = (from: number, to: string) => `calc(${from}px + var(--open-q, 0) * (${to} - ${from}px))`

/*
 * The chip standing in while the sheet opens from it (and closes back into it):
 * its card reshapes onto the sheet's folded Dari/Ke box and its names travel
 * onto the box's names, positions in --twin-* (measured by BottomSheet), driven
 * by --open-q. Everything else on the card fades early.
 */
export function MapFareChipGhost({ rects, ...body }: Omit<BodyProps, 'onOpen' | 'onClear' | 'pairRef' | 'hidePair'> & { rects: ChipRects }) {
  const { card, pair } = rects
  const { accent } = useAccent(body.journey)
  const cardStyle: CSSProperties = {
    left: card.x,
    top: card.y,
    width: lerp(card.w, `var(--twin-card-w, ${card.w}px)`),
    height: lerp(card.h, `var(--twin-card-h, ${card.h}px)`),
    translate: `${lerp(0, `(var(--twin-card-x, ${card.x}px) - ${card.x}px)`)} ${lerp(0, `(var(--twin-card-y, ${card.y}px) - ${card.y}px)`)}`,
    borderRadius: 'calc(24px - var(--open-q, 0) * 12px)',
    backgroundColor: 'color-mix(in oklch, var(--color-stone-100) calc(var(--open-q, 0) * 100%), white)',
    // The chip floats, the folded box sits flat.
    boxShadow: '0 20px 25px -5px rgb(0 0 0 / calc(0.1 * (1 - var(--open-q, 0)))), 0 8px 10px -6px rgb(0 0 0 / calc(0.1 * (1 - var(--open-q, 0))))'
  }
  return (
    <>
      <div data-open-ghost-card className="fixed overflow-hidden" style={cardStyle}>
        <div className="pointer-events-none" style={{ width: card.w, opacity: 'clamp(0, 1 - 3 * var(--open-q, 0), 1)' }}>
          <ChipBody {...body} hidePair />
        </div>
      </div>
      {body.endpoints.from && body.endpoints.to && (
        <span
          data-open-ghost-pair
          className="fixed block"
          style={{
            left: pair.x,
            top: pair.y,
            width: lerp(pair.w, `var(--twin-pair-w, ${pair.w}px)`),
            translate: `${lerp(0, `(var(--twin-pair-x, ${pair.x}px) - ${pair.x}px)`)} ${lerp(0, `(var(--twin-pair-y, ${pair.y}px) - ${pair.y}px)`)}`
          }}
        >
          <FoldedPairNames from={body.endpoints.from.name} to={body.endpoints.to.name} accent={accent} />
        </span>
      )}
    </>
  )
}
