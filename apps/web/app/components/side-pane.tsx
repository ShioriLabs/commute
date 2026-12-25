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

// Horizontal band the pane takes out of the viewport: left margin + card width
// (w-108, 432px, the rail's search row) + an equal gap on its right. Exported so the map's fly-to can center a
// selection in the area left visible beside the pane, the way PEEK_FRACTION
// does for the sheet.
export const SIDE_PANE_OCCUPIED_PX = 464
// Where the card docks below the rail's collapsed pill (12 + 52 + 12), used while a route is being set.
export const RAIL_PILL_RESERVED_PX = 76
// Where the card docks once the rail has stepped aside for it: the rail's own top margin.
export const SIDE_PANE_TOP_PX = 12
// Set by the map: true while the rail has stepped aside, so the base card may float its header there.
export const RailYieldedContext = createContext(false)
// True inside a header the pane floats over the map; the header drops its own backdrop then.
export const FloatingPaneHeaderContext = createContext(false)
export const useFloatingPaneHeader = () => useContext(FloatingPaneHeaderContext)
const SCRIM_RIGHT_FADE_PX = 160
// Scroll distance over which the aura turns white.
const WHITEN_SCROLL_PX = 160
// The colour stays opaque (a cross-fade dips through to the map) and its edge draws in to the white's as the body scrolls.
const WHITE_EDGE: [number, number] = [SIDE_PANE_OCCUPIED_PX - 16, SIDE_PANE_OCCUPIED_PX + 16]
const COLOUR_EDGE: [number, number] = [SIDE_PANE_OCCUPIED_PX, SIDE_PANE_OCCUPIED_PX + SCRIM_RIGHT_FADE_PX]
const colourMask = (progress: number) => {
  // Always drawn in on dark: a long dark fade over the light map looks like a shadow.
  const at = (i: 0 | 1) => `calc(${COLOUR_EDGE[i]}px + ${WHITE_EDGE[i] - COLOUR_EDGE[i]}px * max(${progress}, var(--dark, 0)))`
  return `linear-gradient(to right, black ${at(0)}, transparent ${at(1)})`
}
const WHITE_MASK = `linear-gradient(to right, black ${WHITE_EDGE[0]}px, transparent ${WHITE_EDGE[1]}px)`
// Slide duration, ms. Longer than a sheet snap because the travel is longer.
const DURATION = 250
// Over the card and its floating header.
const GHOST_Z = 'calc(var(--z-index-detail-surface) + 3)'

// Desktop counterpart to BottomSheet: the same detail content as a floating
// card down the left edge, with the map fully visible and interactive around
// it. Deliberately static — no drag, no snap points, no backdrop; the body
// scrolls natively. Shares BottomSheet's props contract so the two are
// interchangeable behind DetailSurface.
// `initialSnap` is deliberately not destructured: this pane has exactly one
// open state, and the props contract is shared with BottomSheet, so accepting
// and ignoring the prop is the whole implementation.
export default function SidePane({ open, onClose, onDismissStart, ariaLabel, header, children, headerDivider = true, headerTint, floatingHeader, dock, openFrom, beside }: BottomSheetProps) {
  // Where this card sits in the deck. Defaults to the top of a stack of one, so
  // a pane rendered without a PaneStackProvider behaves exactly as it did before
  // the deck existed.
  const slot = useDeckSlot()
  const railYielded = useContext(RailYieldedContext)
  const floating = !!floatingHeader && railYielded
  const [floatingHeaderPx, setFloatingHeaderPx] = useState(0)
  const [scrolled, setScrolled] = useState(false)
  // Written per scroll event, not through state: no re-render per frame.
  const whiteRef = useRef<HTMLDivElement>(null)
  const colourRef = useRef<HTMLDivElement>(null)
  // The body's scrollbar gutter: the floating header's right edge follows the rows', which end before it.
  const [gutterPx, setGutterPx] = useState(0)
  const bodyElRef = useRef<HTMLDivElement | null>(null)
  const bodyRef = useCallback((el: HTMLDivElement | null) => {
    bodyElRef.current = el
    if (!el) return
    // Observed: the gutter only appears once the content loads and overflows.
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
  // Drives the transition. The entrance needs one
  // painted frame in the closed position before flipping to the open one.
  const [visible, setVisible] = useState(false)
  const reduced = useReducedMotion()
  const duration = reduced ? 0 : DURATION

  /*
   * The box morph (openFrom): a ghost on <body> grows from the control into the
   * body's [data-open-twin] box while the rest of the card fades in around it,
   * and shrinks back on close. Phase drives the card's styles; the ghost itself
   * is imperative (lib/box-morph.ts).
   */
  const ghostRef = useRef<BoxGhost | null>(null)
  const followRef = useRef<ResizeObserver | null>(null)
  const [morphPhase, setMorphPhase] = useState<'opening' | 'closing' | null>(null)
  const [unroll, setUnroll] = useState(false)
  const openFromRef = useRef(openFrom)
  openFromRef.current = openFrom

  // Every card enters and leaves past the left edge, pushed ones included. The
  // surface is anchored there, so that is both the shorter travel and the same
  // motion the base card appears with — a pushed card reads as another one of
  // these arriving, rather than as a different kind of thing sliding in from the
  // far side of the map.
  const enterFrom = 'translateX(calc(-100% - 2rem))'

  // Ref-mirror the callbacks so `close` can stay a single stable identity:
  // station-sheet captures it in a ref for the departure action, and
  // StationContent is memoized against the prop chain it feeds.
  const onCloseRef = useRef(onClose)
  const onDismissStartRef = useRef(onDismissStart)
  const durationRef = useRef(duration)
  useEffect(() => {
    onCloseRef.current = onClose
    onDismissStartRef.current = onDismissStart
    durationRef.current = duration
  })

  // A close is in flight — guards against firing the dismiss callbacks twice
  // when the parent also flips `open` off mid-exit.
  const closingRef = useRef(false)
  // Whether the pane has been opened at least once. Without it the initial
  // mount (parent renders with open=false until a selection exists) would
  // immediately report a close, same guard BottomSheet's wasOpenRef provides.
  const hasOpenedRef = useRef(false)

  // Entrance: render closed, let it paint, then transition open.
  useEffect(() => {
    if (!open) return
    closingRef.current = false
    hasOpenedRef.current = true
    setScrolled(false)
    // Already fading in with the box (the morph's layout effect ran first).
    if (ghostRef.current) return
    setVisible(false)
    // Two frames, not one: effects run before paint, so a single rAF would
    // apply the open styles in the same frame that first painted the closed
    // ones and the browser would see no change to transition.
    let inner = 0
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setVisible(true))
    })
    return () => {
      cancelAnimationFrame(outer)
      cancelAnimationFrame(inner)
    }
  }, [open])

  // Shrinks the twin box back into the control it opened from. False when there is no morph to reverse.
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
      // Already landed: stands on the twin from the first frame, then travels back.
      void ghost.open({ rect: twin.getBoundingClientRect(), el: twin }, true)
      ghostRef.current = ghost
    }
    setMorphPhase('closing')
    void ghost.back(source.end.rect).then((landed) => {
      if (!landed) return
      hasOpenedRef.current = false
      // The ghost goes in the commit that unmounts the card and shows the control again.
      onCloseRef.current()
    })
    return true
  }, [])

  const close = useCallback(() => {
    if (closingRef.current) return
    closingRef.current = true
    setVisible(false)
    // Before the animation, not after: the map hangs its spotlight exit off
    // this so the scrim lifts alongside the pane rather than once it lands.
    onDismissStartRef.current?.()
    if (shrinkBack()) return
    // Deliberately not cleared on unmount. The parent's close setter is
    // idempotent, and clearing would swallow the close outright if the
    // viewport crosses the breakpoint mid-exit and swaps this pane out.
    setTimeout(() => {
      hasOpenedRef.current = false
      onCloseRef.current()
    }, durationRef.current)
  }, [])

  // Out of the control: the ghost takes its place in the commit that mounts the
  // card, so no frame shows neither. Gone in the commit that unmounts it.
  useLayoutEffect(() => {
    if (!open) return
    const source = reduced ? null : openFromRef.current?.measure()
    const twin = bodyElRef.current?.querySelector<HTMLElement>('[data-open-twin]')
    const card = twin?.closest<HTMLElement>('[role=dialog]')
    if (source && twin && card) {
      /*
       * The card's top is the floating header's height, which only reaches
       * state after a ResizeObserver round. Read it off the DOM now and aim
       * where the twin will be, so the box sets off in the first frame instead
       * of waiting there. The top doesn't transition while morphing.
       */
      const header = floatingHeaderElRef.current
      const landingTop = header ? header.offsetHeight : parseFloat(card.style.top)
      const dy = landingTop - (parseFloat(card.style.top) || 0)
      // Not where the slide would start it: the card stays put while morphing (the next render agrees).
      card.style.transition = 'none'
      card.style.transform = 'none'
      const at = twin.getBoundingClientRect()
      const ghost = new BoxGhost(source.end, source.surface, GHOST_Z)
      ghostRef.current = ghost
      setUnroll(openFromRef.current?.reveal === 'unroll')
      setMorphPhase('opening')
      // The measuring above flushed the hidden styles, so this transitions without waiting for a paint.
      setVisible(true)
      // Fields can still settle after mount (their marks render): the ghost follows.
      const follow = new ResizeObserver(() => {
        // Aimed where the card lands, wherever its top is this frame.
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
    // openFrom and reduced are read once per opening, not followed.
  }, [open])

  // Landed (or never started): the real box takes over in the same commit the ghost leaves.
  // Only on the change back to null: the commit that creates the ghost still renders the old null.
  const lastPhaseRef = useRef(morphPhase)
  useLayoutEffect(() => {
    const was = lastPhaseRef.current
    lastPhaseRef.current = morphPhase
    if (morphPhase !== null || was === null || !ghostRef.current) return
    ghostRef.current.remove()
    ghostRef.current = null
  }, [morphPhase])

  // Parent-driven close. The map switches between hub and station details by
  // setting the other selection, which flips `open` off without any gesture —
  // report it like BottomSheet does so the `if (!selectedHubSlug)` spotlight
  // guards on the other side still see a matching dismiss.
  useEffect(() => {
    if (open || !hasOpenedRef.current) return
    hasOpenedRef.current = false
    if (closingRef.current) return
    onDismissStartRef.current?.()
    onCloseRef.current()
  }, [open])

  // Hand the animated close to the deck, so it can dismiss several cards as one
  // motion. The provider must never drive an exit by flipping `open` off: that
  // path unmounts the card outright (see the early return below), which is the
  // same trap station-sheet.tsx's animatedCloseRef exists to avoid.
  const registerClose = slot.registerClose
  useEffect(() => {
    if (!registerClose || !open) return
    registerClose(close)
    // Station and hub surfaces share the base slot and are mutually exclusive,
    // but both stay mounted — clearing on close stops a dismissed one from
    // answering for whichever is actually on screen.
    return () => registerClose(null)
  }, [registerClose, close, open])

  // Escape belongs to whichever card is on top. Every mounted pane registers a
  // window listener, so without the `above` bail one press would run three
  // handlers at depth 2 and collapse the whole deck at once. On a pushed card it
  // pops one level, matching the back button and the browser's own Back.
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

  // Floating cards don't deck: the one underneath fades out whole, aura and all.
  const { x, scale } = floating ? { x: 0, scale: 1 } : deckGeometry(slot.above)
  const covered = floating && slot.above > 0

  const scrim = floatingHeader ? lineScrim(floatingHeader.tints, 'aura') : undefined
  const top = floating ? floatingHeaderPx : railYielded ? SIDE_PANE_TOP_PX : RAIL_PILL_RESERVED_PX
  const headerShown = visible && slot.above === 0
  // A header with nothing in it takes no room: the body starts at the top.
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
            {/* Scrolling fades white in over the colour, as the phone sheet's scrim whitens with its rise. */}
            <div ref={colourRef} className="absolute inset-0" style={{ background: scrim, maskImage: colourMask(0) }} />
            <div ref={whiteRef} className="absolute inset-0 bg-ground" style={{ opacity: 0, maskImage: WHITE_MASK }} />
          </div>
          {/* Text on the rows' text inset (card left-4, body px-4, row px-4); the pills on the rows' edges. */}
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
          // Floating, the body scrolls to the screen's edge with the margin moved inside it (pb-4 below).
          floating ? 'bottom-0 rounded-b-none' : 'bottom-4',
          floating ? 'shadow-none' : 'bg-ground shadow-2xl'
        )}
        // Covered by another card: out of the tab order and out of the
        // accessibility tree, so exactly one dialog is reachable at any depth.
        inert={slot.above > 0}
        // `unroll-in`/`unroll-out` drive the content under the box (app.css); a plain fade needs only the twin hidden.
        data-box-morphing={morphPhase ? (unroll ? `unroll-${morphPhase === 'closing' ? 'out' : 'in'}` : '') : undefined}
        style={{
        // Under the floating header, in the rail's spot, or below the rail while a route is being set.
          top,
          // Paint order comes from the deck depth rather than from DOM order —
          // see deckZ. This overrides the z-detail-surface class above, which is
          // kept because it is what makes the card's layer legible at a glance;
          // the two cannot disagree, since both resolve the same token.
          zIndex: `calc(var(--z-index-detail-surface) + ${deckZ(slot.above)})`,
          // Inline rather than Tailwind translate utilities: v4 emits those as
          // the `translate` property, which would need a different transition
          // property name than the `transform` this reads as. Same reason the
          // deck's scale is composed into this string rather than applied as a
          // `scale-*` utility.
          // Opening out of a control, the card stays put: the box travels instead.
          transform: visible || morphPhase ? `translateX(${x}px) scale(${scale})` : enterFrom,
          // Anchor the left edge, so scaling a covered card shows up as a shorter
          // card rather than eating the sliver the deck offset just exposed.
          transformOrigin: 'left center',
          // The base card fades as it travels, because it arrives over the map and
          // the fade softens it appearing out of nothing. A pushed card arrives
          // over another card, where the same fade reads as a double exposure —
          // both sets of content legible through each other for the whole slide.
          // It stays opaque and lets the movement alone carry the entrance.
          // Unrolling, the content moves instead of fading (a floating card has no surface of its own to fade).
          opacity: covered ? 0 : slot.role === 'pushed' || visible || (morphPhase && unroll) ? 1 : 0,
          // No `top` transition while morphing: the twin is measured where the card lands.
          transition: duration === 0
            ? undefined
            : morphPhase && unroll
              // Opaque at once: the content's own unroll is the entrance (and the exit).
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
        {/* Thin always, so showing it never reflows the body; only its colour comes and goes. */}
        <div
          ref={bodyRef}
          // Over the wash, greys go translucent (app.css) so boxes take its colour instead of sitting on it.
          data-tinted-boxes={floating || undefined}
          className={clsx(
            // Gutter held even before the content overflows, so a box never narrows when a result lands under it.
            'flex-1 overflow-y-auto overscroll-contain [scrollbar-width:thin] [scrollbar-gutter:stable]',
            floating && 'pb-4',
            floating && !scrolled ? '[scrollbar-color:transparent_transparent]' : '[scrollbar-color:var(--color-slate-300)_transparent]',
            // Scrolled rows fade out under the pills instead of being cut; the jump bar's lead covers the fade.
            floating && scrolled && 'mask-t-from-[calc(100%-16px)]'
          )}
          // The jump bar's background follows the wash: clear over the colour, white once it has whitened.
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
          {/* Ready from the first frame, so a station whose data is cached arrives drawn. Not deferred
            to a transition like the phone sheet: the map re-renders every frame of its fly-to,
            which kept restarting it until long after the slide. */}
          {children(true)}
        </div>
      </div>
    </>
  )
}

// A stacked card's back, on its own row above the title like the settings pages' (BackTitlePage).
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
