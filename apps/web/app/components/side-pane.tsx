import clsx from 'clsx'
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { useReducedMotion } from '~/hooks/reduced-motion'
import { BoxGhost, MORPH_TIMING } from '~/lib/box-morph'
import type { BottomSheetProps } from './bottom-sheet'
import { useDeckSlot } from './pane-stack/context'
import { deckGeometry, deckZ } from './pane-stack/model'
import { lineHeaderDivider, lineHeaderTint } from 'utils/line-header-tint'
import { lineScrim } from 'utils/oklch'
import { CaretLeftIcon } from '@phosphor-icons/react'

/** Margin, card and an equal gap. The map centres selections beside it. */
export const SIDE_PANE_OCCUPIED_PX = 464
/** The top while the rail shows (12 + 52 + 12). */
export const RAIL_PILL_RESERVED_PX = 76
/** The top once the rail is gone. */
export const SIDE_PANE_TOP_PX = 12
/** True while the rail is gone, so the header may float. */
export const RailYieldedContext = createContext(false)
/** True in a floating header, which draws no backdrop. */
export const FloatingPaneHeaderContext = createContext(false)
export const useFloatingPaneHeader = () => useContext(FloatingPaneHeaderContext)
const SCRIM_RIGHT_FADE_PX = 160
/** Scroll distance until the glow is white. */
const WHITEN_SCROLL_PX = 160
/** The colour stays opaque; its edge moves to the white's on scroll. */
const WHITE_EDGE: [number, number] = [SIDE_PANE_OCCUPIED_PX - 16, SIDE_PANE_OCCUPIED_PX + 16]
const COLOUR_EDGE: [number, number] = [SIDE_PANE_OCCUPIED_PX, SIDE_PANE_OCCUPIED_PX + SCRIM_RIGHT_FADE_PX]
const colourMask = (progress: number) => {
  /** Drawn in on dark, where a long fade looks like a shadow. */
  const at = (i: 0 | 1) => `calc(${COLOUR_EDGE[i]}px + ${WHITE_EDGE[i] - COLOUR_EDGE[i]}px * max(${progress}, var(--dark, 0)))`
  return `linear-gradient(to right, black ${at(0)}, transparent ${at(1)})`
}
const WHITE_MASK = `linear-gradient(to right, black ${WHITE_EDGE[0]}px, transparent ${WHITE_EDGE[1]}px)`
/** In ms. Longer than a sheet's, since it travels further. */
const DURATION = 250
/** Over the card and its header. */
const GHOST_Z = 'calc(var(--z-index-detail-surface) + 3)'

/**
 * BottomSheet for desktop: a floating card on the left, without drag or backdrop. Same props;
 * `initialSnap` is ignored on purpose.
 */
export default function SidePane({ open, onClose, onDismissStart, ariaLabel, header, children, headerDivider = true, headerTint, floatingHeader, dock, openFrom, beside }: BottomSheetProps) {
  // The top of a stack of one, without a deck.
  const slot = useDeckSlot()
  const railYielded = useContext(RailYieldedContext)
  const floating = !!floatingHeader && railYielded
  const [floatingHeaderPx, setFloatingHeaderPx] = useState(0)
  const [scrolled, setScrolled] = useState(false)
  // Written on scroll, without rendering.
  const whiteRef = useRef<HTMLDivElement>(null)
  const colourRef = useRef<HTMLDivElement>(null)
  // The scrollbar's width, so the header lines up with the rows.
  const [gutterPx, setGutterPx] = useState(0)
  const bodyElRef = useRef<HTMLDivElement | null>(null)
  const bodyRef = useCallback((el: HTMLDivElement | null) => {
    bodyElRef.current = el
    if (!el) return
    /** Appears only once the content overflows. */
    const observer = new ResizeObserver(() => setGutterPx(el.offsetWidth - el.clientWidth))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const floatingHeaderElRef = useRef<HTMLDivElement | null>(null)
  const floatingHeaderRef = useCallback((el: HTMLDivElement | null) => {
    floatingHeaderElRef.current = el
    if (!el) return
    const observer = new ResizeObserver(() => setFloatingHeaderPx(el.offsetHeight))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  // Paint it closed once before opening.
  const [visible, setVisible] = useState(false)
  const reduced = useReducedMotion()
  const duration = reduced ? 0 : DURATION

  // The morph from `openFrom`. State drives the card, lib/box-morph.ts the ghost.
  const ghostRef = useRef<BoxGhost | null>(null)
  const followRef = useRef<ResizeObserver | null>(null)
  const [morphPhase, setMorphPhase] = useState<'opening' | 'closing' | null>(null)
  const [unroll, setUnroll] = useState(false)
  const openFromRef = useRef(openFrom)
  openFromRef.current = openFrom

  // Every card enters and leaves on the left.
  const enterFrom = 'translateX(calc(-100% - 2rem))'

  // Refs, so `close` stays stable.
  const onCloseRef = useRef(onClose)
  const onDismissStartRef = useRef(onDismissStart)
  const durationRef = useRef(duration)
  useEffect(() => {
    onCloseRef.current = onClose
    onDismissStartRef.current = onDismissStart
    durationRef.current = duration
  })

  // Closing, so never report it twice.
  const closingRef = useRef(false)
  // Opened before, or the first mount reports a close.
  const hasOpenedRef = useRef(false)

  // Paint closed, then open.
  useEffect(() => {
    if (!open) return
    closingRef.current = false
    hasOpenedRef.current = true
    setScrolled(false)
    // Already fading in with the box.
    if (ghostRef.current) return
    setVisible(false)
    // Two frames; with one, nothing transitions.
    let inner = 0
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setVisible(true))
    })
    return () => {
      cancelAnimationFrame(outer)
      cancelAnimationFrame(inner)
    }
  }, [open])

  /** Shrink back into the control. False without a morph. */
  const shrinkBack = useCallback(() => {
    const origin = openFromRef.current
    const body = bodyElRef.current
    if (!origin || durationRef.current === 0 || !body) return false
    const source = origin.measure()
    if (!source) return false
    let ghost = ghostRef.current
    if (!ghost) {
      const twin = body.querySelector<HTMLElement>('[data-open-twin]')
      if (!twin) return false
      ghost = new BoxGhost(source.end, source.surface, GHOST_Z)
      // Already landed, so start on the twin.
      void ghost.open({ rect: twin.getBoundingClientRect(), el: twin }, true)
      ghostRef.current = ghost
    }
    setMorphPhase('closing')
    void ghost.back(source.end.rect).then((landed) => {
      if (!landed) return
      hasOpenedRef.current = false
      // Drop the ghost as the control shows again.
      onCloseRef.current()
    })
    return true
  }, [])

  const close = useCallback(() => {
    if (closingRef.current) return
    closingRef.current = true
    setVisible(false)
    // Before the animation, so the map moves in time.
    onDismissStartRef.current?.()
    if (shrinkBack()) return
    // Never clear this on unmount, or the close is lost.
    setTimeout(() => {
      hasOpenedRef.current = false
      onCloseRef.current()
    }, durationRef.current)
  }, [])

  // Put the ghost in place in the same commit, so no frame is empty.
  useLayoutEffect(() => {
    if (!open) return
    const source = reduced ? null : openFromRef.current?.measure()
    const twin = bodyElRef.current?.querySelector<HTMLElement>('[data-open-twin]')
    const card = twin?.closest<HTMLElement>('[role=dialog]')
    if (source && twin && card) {
      // Read the header from the DOM; state gets its height too late.
      const header = floatingHeaderElRef.current
      const landingTop = header ? header.offsetHeight : parseFloat(card.style.top)
      const dy = landingTop - (parseFloat(card.style.top) || 0)
      // The card stays put while morphing.
      card.style.transition = 'none'
      card.style.transform = 'none'
      const at = twin.getBoundingClientRect()
      const ghost = new BoxGhost(source.end, source.surface, GHOST_Z)
      ghostRef.current = ghost
      setUnroll(openFromRef.current?.reveal === 'unroll')
      setMorphPhase('opening')
      // Measuring flushed the styles, so no need to wait.
      setVisible(true)
      /** Follow fields that settle later. */
      const follow = new ResizeObserver(() => {
        // Aim where the card lands.
        const r = twin.getBoundingClientRect()
        ghost.retarget(new DOMRect(r.x, r.y + landingTop - card.getBoundingClientRect().top, r.width, r.height))
      })
      follow.observe(twin)
      followRef.current = follow
      void ghost.open({ rect: new DOMRect(at.x, at.y + dy, at.width, at.height), el: twin }).then((landed) => {
        follow.disconnect()
        if (landed) setMorphPhase(phase => (phase === 'opening' ? null : phase))
      })
    }
    return () => {
      followRef.current?.disconnect()
      followRef.current = null
      ghostRef.current?.remove()
      ghostRef.current = null
      setMorphPhase(null)
    }
    // Read once per opening.
  }, [open])

  // Swap in the real box as the ghost leaves. Only on the change back to null.
  const lastPhaseRef = useRef(morphPhase)
  useLayoutEffect(() => {
    const was = lastPhaseRef.current
    lastPhaseRef.current = morphPhase
    if (morphPhase !== null || was === null || !ghostRef.current) return
    ghostRef.current.remove()
    ghostRef.current = null
  }, [morphPhase])

  // Closed by the parent. Report it, as BottomSheet does.
  useEffect(() => {
    if (open || !hasOpenedRef.current) return
    hasOpenedRef.current = false
    if (closingRef.current) return
    onDismissStartRef.current?.()
    onCloseRef.current()
  }, [open])

  // Give the deck the animated close; flipping `open` skips the exit.
  const registerClose = slot.registerClose
  useEffect(() => {
    if (!registerClose || !open) return
    registerClose(close)
    // Clear on close; stations and hubs share this slot.
    return () => registerClose(null)
  }, [registerClose, close, open])

  // Only the top card answers Escape, by popping one level.
  const onBack = slot.onBack
  useEffect(() => {
    if (!open || slot.above > 0) return
    const dismiss = slot.role === 'pushed' ? onBack : close
    if (!dismiss) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismiss()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, close, onBack, slot.above, slot.role])

  if (!open) return null

  // Floating cards don't stack; the lower one fades out.
  const { x, scale } = floating ? { x: 0, scale: 1 } : deckGeometry(slot.above)
  const covered = floating && slot.above > 0

  const scrim = floatingHeader ? lineScrim(floatingHeader.tints, 'aura') : undefined
  const top = floating ? floatingHeaderPx : railYielded ? SIDE_PANE_TOP_PX : RAIL_PILL_RESERVED_PX
  const headerShown = visible && slot.above === 0
  // An empty header takes no room.
  const headerContent = header(close)

  return (
    <>
      {floating && (
        <div
          className={clsx(
            'fixed left-0 top-0 pointer-events-none transition-[opacity,translate] duration-240 ease-ios-spring motion-reduce:transition-none',
            headerShown ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-2'
          )}
          style={{
            zIndex: `calc(var(--z-index-detail-surface) + ${deckZ(slot.above)})`
          }}
          inert={slot.above > 0}
        >
          <div
            aria-hidden
            className="absolute left-0 top-0 h-dvh"
            style={{ width: SIDE_PANE_OCCUPIED_PX + SCRIM_RIGHT_FADE_PX }}
          >
            {/* Scrolling fades white in over the colour. */}
            <div ref={colourRef} className="absolute inset-0" style={{ background: scrim, maskImage: colourMask(0) }} />
            <div ref={whiteRef} className="absolute inset-0 bg-ground" style={{ opacity: 0, maskImage: WHITE_MASK }} />
          </div>
          {/* Line up with the rows' text and edges. */}
          <div ref={floatingHeaderRef} className={clsx('relative w-[calc(var(--spacing)*108+var(--spacing)*4)] pl-12 pointer-events-auto', headerContent && 'pt-6 pb-4')} style={{ paddingRight: 32 + gutterPx }}>
            <FloatingPaneHeaderContext value>
              {headerContent}
            </FloatingPaneHeaderContext>
            {dock ? <div className="mt-4 -mx-4">{dock}</div> : null}
          </div>
        </div>
      )}
      {beside && (
        <div
          className={clsx(
            'fixed transition-opacity duration-240 ease-ios-spring motion-reduce:transition-none',
            headerShown ? 'opacity-100' : 'opacity-0'
          )}
          style={{ left: SIDE_PANE_OCCUPIED_PX, top: SIDE_PANE_TOP_PX, zIndex: `calc(var(--z-index-detail-surface) + ${deckZ(slot.above)})` }}
          inert={!headerShown}
        >
          {beside(close)}
        </div>
      )}
      <div
        className={clsx(
          'fixed left-4 z-detail-surface w-108 rounded-2xl flex flex-col overflow-hidden',
          // Floating scrolls to the screen's edge; the margin is inside.
          floating ? 'bottom-0 rounded-b-none' : 'bottom-4',
          floating ? 'shadow-none' : 'bg-ground shadow-2xl'
        )}
        // Covered, so only one dialog can be reached.
        inert={slot.above > 0}
        // For app.css.
        data-box-morphing={morphPhase ? (unroll ? `unroll-${morphPhase === 'closing' ? 'out' : 'in'}` : '') : undefined}
        style={{
        // Below the header, or below the rail.
          top,
          // From the depth, not the DOM order. See deckZ.
          zIndex: `calc(var(--z-index-detail-surface) + ${deckZ(slot.above)})`,
          // Inline, since Tailwind emits `translate`, not `transform`. Stays put when opening from a control.
          transform: visible || morphPhase ? `translateX(${x}px) scale(${scale})` : enterFrom,
          // Scale from the left, to keep the sliver showing.
          transformOrigin: 'left center',
          // Only the base card fades. A pushed one would show the other through it.
          opacity: covered ? 0 : slot.role === 'pushed' || visible || (morphPhase && unroll) ? 1 : 0,
          // The twin is measured where the card lands.
          transition: duration === 0
            ? undefined
            : morphPhase && unroll
              // The unroll is the entrance.
              ? undefined
              : morphPhase === 'closing'
                ? `opacity ${MORPH_TIMING.out.duration}ms ${MORPH_TIMING.out.easing}`
                : morphPhase
                  ? `opacity ${MORPH_TIMING.in.duration}ms ${MORPH_TIMING.in.easing}`
                  : `transform ${duration}ms cubic-bezier(0.32, 0.72, 0, 1), opacity ${duration}ms ease-out, top 240ms var(--ease-ios-spring)`,
          willChange: 'transform'
        }}
        role="dialog"
        aria-label={ariaLabel}
      >
        {!floating && headerContent && (
          <div
            className={clsx('shrink-0 px-6 py-4', headerDivider && 'border-b', headerDivider && !headerTint && 'border-slate-100')}
            style={headerTint ? { ...lineHeaderTint(headerTint), borderBottomColor: lineHeaderDivider(headerTint) } : undefined}
          >
            {headerContent}
          </div>
        )}
        {/* Always takes its space; only the colour changes. */}
        <div
          ref={bodyRef}
          // Greys go translucent over the colour.
          data-tinted-boxes={floating || undefined}
          className={clsx(
            // Reserve the scrollbar's space, or boxes narrow when a result lands.
            'flex-1 overflow-y-auto overscroll-contain [scrollbar-width:thin] [scrollbar-gutter:stable]',
            floating && 'pb-4',
            floating && !scrolled ? '[scrollbar-color:transparent_transparent]' : '[scrollbar-color:var(--color-slate-300)_transparent]',
            // Fade rows out under the pills.
            floating && scrolled && 'mask-t-from-[calc(100%-16px)]'
          )}
          // The jump bar turns white with the glow.
          style={floating ? { '--jump-bar-lead': '16px', '--jump-bar-bg': 'transparent', '--jump-bar-blur': '0px' } as CSSProperties : undefined}
          onScroll={(e) => {
            const y = e.currentTarget.scrollTop
            setScrolled(y > 0)
            const progress = Math.min(1, y / WHITEN_SCROLL_PX)
            if (whiteRef.current) whiteRef.current.style.opacity = String(progress)
            if (colourRef.current) colourRef.current.style.maskImage = colourMask(progress)
            if (floating) e.currentTarget.style.setProperty('--jump-bar-bg', `color-mix(in srgb, var(--color-ground) ${progress * 100}%, transparent)`)
          }}
        >
          {/* Ready at once. A transition would restart on every map frame. */}
          {children(true)}
        </div>
      </div>
    </>
  )
}

/** A stacked card's back button, above the title. */
export function PaneBackButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Kembali"
      className="shrink-0 -ml-2 rounded-full flex items-center justify-center w-9 h-9 text-slate-900 hover:bg-paper/60 cursor-pointer"
    >
      <CaretLeftIcon weight="bold" className="w-6 h-6" />
    </button>
  )
}
