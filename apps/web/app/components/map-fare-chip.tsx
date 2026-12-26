import { useLayoutEffect, useRef, type CSSProperties, type Ref } from 'react'
import { ArrowRightIcon, CaretDownIcon, CaretUpIcon, XIcon } from '@phosphor-icons/react'
import clsx from 'clsx'
import type { OtwJourney } from '@commute/schemas'
import type { FareCriteria } from 'utils/fare-criteria'
import { formatClock, formatDuration, formatFare } from 'utils/format'
import { boardsAtOf } from 'utils/journey-key'
import { lineScrim } from 'utils/oklch'
import { useClock } from '~/hooks/clock'
import { LINE_COLOR_FALLBACK } from './transit-geometry'
import type { PickableStation } from './fare-sheet/pickable-station'
import FoldedPairNames, { FoldedPairSettings } from './fare-sheet/folded-pair-names'
import { RideChain, useLegLines } from './fare-sheet/journey-chain'
import { estimatedDurationOf, walkOnlyLength } from './fare-sheet/journeys'
import { ridesOf } from './fare-sheet/steps'

export interface ChipRect { x: number, y: number, w: number, h: number }
/** Where the card and names are, for the morph. */
export interface ChipRects { card: ChipRect, pair: ChipRect }

interface BodyProps {
  endpoints: { from: PickableStation | null, to: PickableStation | null }
  journey: OtwJourney | null
  hasError: boolean
  isLoading: boolean
  onOpen?: () => void
  onClear?: () => void
  pairRef?: Ref<HTMLSpanElement>
  /** The ghost draws the names. */
  hidePair?: boolean
  /** Desktop: the caret points down. */
  opensDown?: boolean
}

function useAccent(journey: OtwJourney | null) {
  const legLines = useLegLines()
  const rides = journey ? ridesOf(journey) : []
  const tints = rides.map(ride => legLines(ride)[0]?.color ?? LINE_COLOR_FALLBACK)
  return { tints, accent: tints[0] ?? '#F55875' }
}

function ChipBody({ endpoints, journey, hasError, isLoading, onOpen, onClear, pairRef, hidePair = false, opensDown = false }: BodyProps) {
  const now = useClock()
  const { tints, accent } = useAccent(journey)
  const boardsAt = journey ? boardsAtOf(journey) : null
  const minutesAway = boardsAt ? Math.floor((Date.parse(boardsAt) - now) / 60000) : null
  const live = minutesAway !== null && minutesAway < 60
  const onFoot = journey ? walkOnlyLength(journey) : null
  const lead = boardsAt
    ? (minutesAway! <= 0 ? 'Sekarang' : live ? `${minutesAway} mnt lagi` : formatClock(boardsAt))
    : journey?.leaveBy ? `Sekitar ${formatClock(journey.leaveBy)}` : onFoot ?? 'Tanpa jadwal'
  const duration = journey && (boardsAt && journey.arrivalAt ? formatDuration(boardsAt, journey.arrivalAt) : estimatedDurationOf(journey))
  const unavailable = hasError || (!isLoading && journey?.totalFare == null)

  return (
    <>
      <div aria-hidden className="h-1.5" style={{ background: lineScrim(tints.length ? tints : [accent]) }} />
      <div className="px-4 pt-2 pb-3 flex flex-col gap-2">
        <div className="flex items-start gap-2">
          <button type="button" onClick={onOpen} className="flex-1 min-w-0 pt-1 text-left cursor-pointer">
            {/* Two lines even while loading, so nothing jumps. */}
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
              ? <span className="text-sm text-slate-600">Tarif tidak tersedia</span>
              : (
                  <>
                    <span className="flex-1 min-w-0">
                      <span className={clsx('block text-2xl font-bold tabular-nums leading-tight', live && 'text-emerald-700')}>{lead}</span>
                      <span className="block text-sm font-semibold text-slate-600 tabular-nums truncate">
                        {boardsAt && journey?.arrivalAt
                          ? (
                              <>
                                {formatClock(boardsAt)}
                                <ArrowRightIcon weight="bold" aria-label="sampai" className="inline mx-1 w-3.5 h-3.5 -mt-0.5 text-slate-500" />
                                {formatClock(journey.arrivalAt)}
                                {duration ? ` · ${duration}` : ''}
                              </>
                            )
                          : duration ?? (onFoot ? 'Jalan kaki aja' : null)}
                      </span>
                    </span>
                    {journey && (
                      <span className="shrink-0 flex flex-col items-end gap-1">
                        <RideChain journey={journey} />
                        <span className="text-sm font-bold text-slate-700">{formatFare(journey.totalFare!)}</span>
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
          {opensDown
            ? <CaretDownIcon weight="bold" aria-hidden className="w-4 h-4" />
            : <CaretUpIcon weight="bold" aria-hidden className="w-4 h-4" />}
          Lihat rute
        </button>
      </div>
    </>
  )
}

interface MapFareChipProps extends Omit<BodyProps, 'onOpen' | 'pairRef' | 'hidePair'> {
  /** `el` is for the desktop morph. */
  onOpen: (rects: ChipRects | null, el: HTMLElement | null) => void
  onClear: () => void
  /** For the buttons above it and the camera. */
  onHeight?: (px: number) => void
  /** The ghost already stands here, so skip the entrance. */
  instant?: boolean
  /** Hand a drag to the sheet. */
  onDragStart?: (rects: ChipRects, clientY: number) => void
  onDragMove?: (clientY: number, t: number) => void
  onDragEnd?: () => void
  /** The ghost has taken over. */
  hidden?: boolean
  /** Desktop: keep the space, draw nothing. */
  ghosted?: boolean
  /** Desktop: under the search row. */
  docked?: 'phone' | 'desktop'
}

/** Upward travel before a press becomes a drag. */
const DRAG_START_PX = 8

const rectOf = (node: Element): ChipRect => {
  const box = node.getBoundingClientRect()
  return { x: box.left, y: box.top, w: box.width, h: box.height }
}

/** The drawn route while the sheet is closed. The whole card opens it. */
export default function MapFareChip({ onOpen, onHeight, instant = false, onDragStart, onDragMove, onDragEnd, hidden = false, ghosted = false, docked = 'phone', ...body }: MapFareChipProps) {
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<{ y: number, id: number, active: boolean } | null>(null)
  const suppressClick = useRef(false)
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

  const rects = () => (ref.current && pairRef.current ? { card: rectOf(ref.current), pair: rectOf(pairRef.current) } : null)
  const open = () => onOpen(rects(), ref.current)

  const onPointerDown = (event: React.PointerEvent) => {
    // The map would capture the pointer.
    event.stopPropagation()
    if ((event.target as HTMLElement).closest('[aria-label="Hapus rute dari peta"]')) return
    drag.current = { y: event.clientY, id: event.pointerId, active: false }
  }
  const onPointerMove = (event: React.PointerEvent) => {
    const state = drag.current
    if (!state || state.id !== event.pointerId) return
    const dy = event.clientY - state.y
    if (!state.active) {
      const box = rects()
      if (dy < -DRAG_START_PX && box) {
        state.active = true
        ref.current?.setPointerCapture(event.pointerId)
        onDragStart?.(box, state.y)
      } else if (Math.abs(dy) > DRAG_START_PX) {
        drag.current = null
      }
      return
    }
    onDragMove?.(event.clientY, event.timeStamp)
  }
  const onPointerEnd = (event: React.PointerEvent) => {
    const state = drag.current
    drag.current = null
    if (!state?.active || state.id !== event.pointerId) return
    suppressClick.current = true
    onDragEnd?.()
  }

  return (
    <div
      ref={ref}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onClickCapture={(event) => {
        if (!suppressClick.current) return
        suppressClick.current = false
        event.preventDefault()
        event.stopPropagation()
      }}
      className={clsx(
        'z-map-chrome bg-ground overflow-hidden touch-none',
        // Match the search bar.
        docked === 'desktop' ? 'relative mt-3 rounded-2xl shadow-lg' : 'absolute inset-x-3 bottom-3 rounded-3xl shadow-xl',
        !instant && 'map-chrome-enter',
        hidden && 'opacity-0',
        // Use visibility; the entrance outranks an opacity class.
        ghosted && 'invisible'
      )}
    >
      <ChipBody {...body} onOpen={open} pairRef={pairRef} opensDown={docked === 'desktop'} />
    </div>
  )
}

const Q = 'var(--chip-q, 0)'
const lerp = (from: number, to: string) => `calc(${from}px + ${Q} * (${to} - ${from}px))`
/** The twin's top once at peek. Its live spot starts below the screen. */
const liveY = (key: string, fallback: number) =>
  `(var(--vh) - var(--peek-h) + var(--twin-${key}-offy, calc(${fallback}px - var(--vh) + var(--peek-h))))`

/** The chip becoming the Dari/Ke box as the sheet rises to peek (--chip-q). */
export function MapFareChipGhost({ rects, criteria, ...body }: Omit<BodyProps, 'onOpen' | 'onClear' | 'pairRef' | 'hidePair'> & { rects: ChipRects, criteria: FareCriteria }) {
  const { card, pair } = rects
  const { accent } = useAccent(body.journey)
  const late = { opacity: `clamp(0, (${Q} - 0.5) * 2, 1)` }
  const cardStyle: CSSProperties = {
    left: card.x,
    top: card.y,
    width: lerp(card.w, `var(--twin-card-w, ${card.w}px)`),
    height: lerp(card.h, `var(--twin-card-h, ${card.h}px)`),
    translate: `calc(${Q} * (var(--twin-card-x, ${card.x}px) - ${card.x}px)) calc(${Q} * (${liveY('card', card.y)} - ${card.y}px))`,
    borderRadius: `calc(24px - ${Q} * 12px)`,
    // Late, since the box is see-through over the map.
    backgroundColor: `color-mix(in srgb, var(--twin-card-bg, var(--color-ground)) calc(${Q} * ${Q} * ${Q} * ${Q} * 100%), var(--color-ground))`,
    // The chip floats, the box is flat.
    boxShadow: [
      `inset 0 0 0 calc(${Q} * 2px) color-mix(in srgb, var(--twin-card-border, transparent) calc(${Q} * 100%), transparent)`,
      `0 20px 25px -5px rgb(0 0 0 / calc(0.1 * (1 - ${Q})))`,
      `0 8px 10px -6px rgb(0 0 0 / calc(0.1 * (1 - ${Q})))`
    ].join(', ')
  }
  return (
    <>
      <div data-open-ghost-card className="fixed overflow-hidden" style={cardStyle}>
        <div className="pointer-events-none" style={{ width: card.w, opacity: `clamp(0, 1 - 3 * ${Q}, 1)` }}>
          <ChipBody {...body} hidePair />
        </div>
        {/* The box's caret. */}
        <CaretDownIcon data-open-ghost-tint weight="bold" aria-hidden className="absolute right-4.5 top-4.5 w-4 h-4 text-slate-500" style={late} />
      </div>
      {body.endpoints.from && body.endpoints.to && (
        <span
          data-open-ghost-pair
          className="fixed block"
          style={{
            left: pair.x,
            top: pair.y,
            width: lerp(pair.w, `var(--twin-pair-w, ${pair.w}px)`),
            translate: `calc(${Q} * (var(--twin-pair-x, ${pair.x}px) - ${pair.x}px)) calc(${Q} * (${liveY('pair', pair.y)} - ${pair.y}px))`
          }}
        >
          <FoldedPairNames from={body.endpoints.from.name} to={body.endpoints.to.name} accent={accent} />
          <span data-open-ghost-tint className="block" style={late}>
            <FoldedPairSettings criteria={criteria} />
          </span>
        </span>
      )}
    </>
  )
}
