import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { ArrowCircleRightIcon, ArrowsDownUpIcon, CaretDownIcon, XIcon } from '@phosphor-icons/react'
import clsx from 'clsx'
import type { FareCriteria } from 'utils/fare-criteria'
import StationField from '~/components/fare-sheet/station-field'
import { FoldedPairSettings } from '~/components/fare-sheet/folded-pair-names'
import type { PickableStation } from '~/components/fare-sheet/pickable-station'

export type RouteEnd = 'origin' | 'destination'

interface Collapse {
  // The page's scroller (or the window past it): its first `delta` px of scroll fold the card.
  scrollRef: RefObject<HTMLElement | null>
  criteria: FareCriteria
  // The arrow's colour: the answer's first ridden line, as on the fare sheet's folded box.
  accent: string
}

interface Props {
  origin: PickableStation | null
  destination: PickableStation | null
  // The end being typed into, or null while both are just showing.
  armed: RouteEnd | null
  query: string
  onQueryChange: (value: string) => void
  onArm: (end: RouteEnd) => void
  onCancel: () => void
  onSwap: () => void
  // Leaves route picking, back to the plain search bar.
  onClose: () => void
  // The card's bottom row: the criteria bar, attached.
  footer?: ReactNode
  // With an answer showing: scrolling folds the card into the O/D summary.
  collapse?: Collapse
}

/*
 * The search bar, turned into the Dari/Ke pair.
 *
 * Same card as FarePanel's, with one difference: the end being filled becomes
 * the text input, and the search page's own list below answers it. FarePanel
 * keeps its copy because /fare and the map still pick over the dialog.
 */
export default function RouteSelector({ collapse, ...props }: Props) {
  if (!collapse || !props.origin || !props.destination) return <Card {...props} />
  return <Collapsible {...props} origin={props.origin} destination={props.destination} collapse={collapse} />
}

function Card({ origin, destination, armed, query, onQueryChange, onArm, onCancel, onSwap, onClose, footer, morph = false }: Omit<Props, 'collapse'> & { morph?: boolean }) {
  return (
    <div data-od-card={morph ? '' : undefined} className={clsx('flex flex-col rounded-xl border-2 divide-y-2 divide-stone-200/60 overflow-hidden', morph ? 'border-transparent' : 'border-stone-200/40')}>
      <div data-od-rows className="relative flex flex-col divide-y divide-stone-200/60">
        <StationField
          label="Dari"
          station={origin}
          onClick={() => onArm('origin')}
          armed={armed === 'origin'}
          query={query}
          onQueryChange={onQueryChange}
          onCancel={onCancel}
          wide
          morph={morph ? 'from' : undefined}
        />
        <StationField
          label="Ke"
          station={destination}
          onClick={() => onArm('destination')}
          armed={armed === 'destination'}
          query={query}
          onQueryChange={onQueryChange}
          onCancel={onCancel}
          wide
          morph={morph ? 'to' : undefined}
        />
        {/* Both controls ride the card's right edge, straddling the divider:
          swap acts on the pair, close on the whole selector, so neither
          belongs to one row. The fields reserve room for them (`wide`). */}
        <div data-od-fade={morph ? '' : undefined} className="absolute right-2 top-1/2 -translate-y-1/2 z-[1] flex items-center gap-1">
          <button
            type="button"
            onClick={onSwap}
            aria-label="Tukar stasiun asal dan tujuan"
            className="rounded-full bg-white border-2 border-stone-200/60 shadow-sm p-3 cursor-pointer"
          >
            <ArrowsDownUpIcon weight="bold" className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup rute"
            className="w-10 h-10 rounded-full flex items-center justify-center text-slate-500 cursor-pointer"
          >
            <XIcon weight="bold" className="w-5 h-5" />
          </button>
        </div>
      </div>
      {footer && morph ? <div data-od-fade>{footer}</div> : footer}
    </div>
  )
}

// Layout offset inside `root`, so translates mid-fold don't skew the measure.
function offsetIn(node: HTMLElement, root: HTMLElement) {
  let x = 0
  let y = 0
  let current: HTMLElement | null = node
  while (current && current !== root) {
    x += current.offsetLeft
    y += current.offsetTop
    current = current.offsetParent as HTMLElement | null
    // offsetLeft starts inside the parent's border.
    if (current && current !== root) {
      x += current.clientLeft
      y += current.clientTop
    }
  }
  return { x, y }
}

/*
 * The card folding into the fare sheet's O/D summary over the first `delta` px
 * of scroll (--od-p on the nearest [data-od-host]). Its layout height never
 * changes, so the answer below doesn't jump; the frame, clip and the host's
 * background shrink instead, keeping the card's bottom on the answer's top.
 */
function Collapsible({ collapse, ...props }: Omit<Props, 'collapse' | 'origin' | 'destination'> & { origin: PickableStation, destination: PickableStation, collapse: Collapse }) {
  const { scrollRef, criteria, accent } = collapse
  const rootRef = useRef<HTMLDivElement>(null)
  const foldedRef = useRef<HTMLButtonElement>(null)
  const [collapsed, setCollapsed] = useState(false)

  useLayoutEffect(() => {
    const root = rootRef.current
    const folded = foldedRef.current
    const scroller = scrollRef.current
    const host = root?.closest<HTMLElement>('[data-od-host]')
    if (!root || !folded || !scroller || !host) return
    let delta = 0
    const set = (key: string, px: number) => host.style.setProperty(`--od-${key}`, `${px}px`)
    const measure = () => {
      const full = root.offsetHeight
      delta = Math.max(0, full - folded.offsetHeight)
      set('full', full)
      set('delta', delta)
      for (const key of ['from', 'to']) {
        const name = root.querySelector<HTMLElement>(`[data-od-name="${key}"]`)
        const twin = folded.querySelector<HTMLElement>(`[data-od-twin="${key}"]`)
        if (!name || !twin) continue
        // Its own resting width, free of the fold's width and no-shrink rules.
        name.style.width = 'auto'
        name.style.flexShrink = '1'
        const a = offsetIn(name, root)
        const b = offsetIn(twin, root)
        set(`${key}-dx`, b.x - a.x)
        set(`${key}-dy`, b.y - a.y)
        set(`${key}-w0`, name.offsetWidth)
        set(`${key}-w`, twin.offsetWidth)
        name.style.width = ''
        name.style.flexShrink = ''
      }
      const mark = root.querySelector<HTMLElement>('[data-od-mark="to"]')
      const arrow = folded.querySelector<HTMLElement>('[data-od-arrow]')
      if (mark && arrow) {
        const a = offsetIn(mark, root)
        const b = offsetIn(arrow, root)
        set('mark-dx', b.x + arrow.offsetWidth / 2 - a.x - mark.offsetWidth / 2)
        set('mark-dy', b.y + arrow.offsetHeight / 2 - a.y - mark.offsetHeight / 2)
      }
      apply()
    }
    // The sheet scrolls the section; standalone /search scrolls the window past it.
    const scrolled = () => scroller.scrollTop + Math.max(0, -scroller.getBoundingClientRect().top)
    const apply = () => {
      const p = delta > 0 ? Math.min(1, Math.max(0, scrolled() / delta)) : 0
      host.style.setProperty('--od-p', String(p))
      setCollapsed(p > 0.5)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    observer.observe(folded)
    scroller.addEventListener('scroll', apply, { passive: true })
    window.addEventListener('scroll', apply, { passive: true })
    return () => {
      observer.disconnect()
      scroller.removeEventListener('scroll', apply)
      window.removeEventListener('scroll', apply)
      host.style.setProperty('--od-p', '0')
      host.style.setProperty('--od-delta', '0px')
    }
  }, [scrollRef])

  return (
    <div
      ref={rootRef}
      data-od-collapsible
      className="relative pointer-events-auto"
      style={{ clipPath: 'inset(0 0 calc(var(--od-p, 0) * var(--od-delta, 0px)) 0 round 12px)' }}
    >
      <div
        aria-hidden
        className="absolute inset-x-0 top-0 rounded-xl border-2 border-stone-200/40 bg-stone-100/80 pointer-events-none"
        style={{ height: 'calc(var(--od-full, 100%) - var(--od-p, 0) * var(--od-delta, 0px))' }}
      />
      <div inert={collapsed} className="relative">
        <Card {...props} morph />
      </div>
      <button
        ref={foldedRef}
        type="button"
        onClick={() => {
          const scroller = scrollRef.current
          if (scroller && scroller.scrollTop > 0) scroller.scrollTo({ top: 0, behavior: 'smooth' })
          else window.scrollTo({ top: 0, behavior: 'smooth' })
        }}
        aria-label={`Ubah rute: ${props.origin.name} ke ${props.destination.name}`}
        aria-hidden={!collapsed}
        tabIndex={collapsed ? 0 : -1}
        className={clsx('absolute inset-x-0 top-0 border-2 border-transparent text-left cursor-pointer', !collapsed && 'pointer-events-none')}
      >
        <span className="px-4 py-3 flex items-start gap-3">
          <span className="flex-1 min-w-0">
            <span data-od-twin="from" className="block w-fit max-w-full font-bold truncate">{props.origin.name}</span>
            <span className="flex items-center gap-1.5 font-bold">
              <span data-od-arrow className="shrink-0 flex">
                <ArrowCircleRightIcon weight="fill" aria-hidden className="w-5 h-5" style={{ color: accent }} />
              </span>
              <span data-od-twin="to" className="min-w-0 truncate">{props.destination.name}</span>
            </span>
            <span data-od-in className="block">
              <FoldedPairSettings criteria={criteria} />
            </span>
          </span>
          <CaretDownIcon data-od-in weight="bold" className="mt-1 w-4 h-4 shrink-0 text-slate-400" />
        </span>
      </button>
    </div>
  )
}
