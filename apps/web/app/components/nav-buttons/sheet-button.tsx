import { Dialog, DialogBackdrop, DialogPanel, Transition } from '@headlessui/react'
import clsx from 'clsx'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type TransitionEvent } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { cubicBezierAt, linearEasing, measureBox, morphStyle, type CubicBezier } from 'utils/morph'
import { useReducedMotion } from '~/hooks/reduced-motion'
import { isSheetEntry, SHEET_ENTRY } from './sheet-entry'

interface Props {
  // Home's child route this sheet shows ('/search', '/settings').
  url: string
  // Button face: bold first line, rest of the label, and the icon in the
  // bottom-right circle (pass sizing classes on the icon, e.g. "w-12 h-12").
  title: string
  subtitle: ReactNode
  icon: ReactNode
  className?: string
  // Fills the card face with the app accent instead of white. The rail holds
  // more cards than fit on a phone, so the one action most people came for has
  // to be visibly the primary one rather than the first of several identical
  // white cards.
  accent?: boolean
  // Sheet content, rendered inside the fullscreen DialogPanel. Use headlessui
  // CloseButton/DialogTitle inside it; closing goes through this Dialog.
  children: ReactNode
}

// Nav rail card that morphs into a fullscreen sheet: the DialogPanel's closed
// state is transformed to the button's rect (via a panel-scoped
// --panel-transform, see the layout effect below), so opening animates the card
// expanding to fill the screen. The router owns the history (sheet-entry.ts):
// the sheet is open while its entry is current, so back, forward and a reload
// all land right.

// Card face (and the tint that stands in for it during the morph).
const ACCENT_BG = 'bg-brand'
// Its pieces slide out of the card as the sheet opens and back in as it lands.
const FACE = 'ease-in-out transition-transform transform-gpu duration-200 motion-reduce:translate-y-0'

// Timing for the morph. Derived from one another rather than restated, and fed
// to the elements as custom properties, because the relationships between them
// are load-bearing rather than stylistic — a class string that drifts out of
// step with these breaks the animation in ways that look like something else.

// Card → fullscreen. Everything else is expressed relative to this.
const PANEL_MS = 250
// --ease-ios-spring from app.css, restated as numbers because the accent tint
// below is computed from it. Not Tailwind's ease-out: that one covers 95% of
// the distance by 60% of the duration and crawls the rest, so the landing read
// as a stall.
const PANEL_EASE: CubicBezier = [0.36, 0.66, 0.04, 1]

// The accent tint's opacity as a function of the panel's SIZE, not of time:
// how close the panel is to card size, raised to TINT_POWER, in both
// directions. Measured against the clock instead (a delay plus ease-in on
// close, a short fade on open), the colour lagged the shape by ~100ms either
// way, because the panel is ~95% of the way there well before it ends: closing
// shrank as a white ghost and only turned pink once it had stopped moving.
//
// The power keeps the colour to the card end of the morph. At 2 the pink
// covered about half of a still-large panel, and colour plus shape changing
// across that much screen read as hyperactive next to the plain white Settings
// card; at 4 the large moving surface stays white and the pink gathers only as
// the panel closes in on the card. linear() because "a power of another curve"
// is not a cubic-bezier.
//
// Opening animates the tint 1 → 0, so its easing is 1 - (1 - p)^n; closing
// animates 0 → 1 against progress toward the card, so it is p^n.
const TINT_POWER = 4
const TINT_IN_EASE = linearEasing(x => 1 - (1 - cubicBezierAt(PANEL_EASE, x)) ** TINT_POWER)
const TINT_OUT_EASE = linearEasing(x => cubicBezierAt(PANEL_EASE, x) ** TINT_POWER)

// On close the landed panel crossfades into the card over this tail. Linear,
// and starting once the panel is ~97% landed with the tint ~94% in: on the
// panel's own front-loaded curve it was 80% gone before the tint had finished
// turning pink, and any later than this the iOS curve leaves a blank card
// sitting still for ~80ms before the face's slide-in shows through.
const LAND_FADE_MS = 100

// The card-face mask has to outlive the panel's shrink. Drop it to or below
// PANEL_MS and headlessui unmounts the mask while the panel is still shrinking,
// which re-reveals the sheet mid-morph. Front-load the *curve* on leave (see the
// mask's class) rather than shortening this.
const MASK_MS = PANEL_MS + 50

export default function SheetButton({ url, title, subtitle, icon, className, accent = false, children }: Props) {
  const location = useLocation()
  const navigate = useNavigate()
  const onEntry = location.pathname === url && isSheetEntry(location)
  // A tap the router hasn't caught up with yet: the morph starts in the tap's own
  // frame, not once the route's chunk has landed.
  // `cancel`: closed again before the entry it opened arrived.
  const [tapped, setTapped] = useState<'open' | 'close' | 'cancel' | null>(null)
  if ((tapped === 'open' && onEntry) || (tapped === 'close' && !onEntry)) setTapped(null)
  const isOpen = tapped === 'open' || (onEntry && tapped === null)
  // Home mounted with the sheet already open (back from a page it led to, a reload):
  // it stands there from the first frame instead of growing out of the card.
  const [restored, setRestored] = useState(onEntry)
  if (restored && !isOpen) setRestored(false)

  const reducedMotion = useReducedMotion()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)

  // The panel's closed state maps its own box onto the card's.
  //
  // Measuring the panel itself is the whole point. Deriving its box from
  // window.innerWidth/innerHeight and assuming an origin of (0, 0) instead, as
  // this used to, assumes a geometry nobody guarantees: `mt-auto` pushes the
  // panel down by whatever space is left over, and the panel's own height is a
  // CSS unit that can be retuned (it was 100vh, which tracks the *large*
  // viewport and so diverged from innerHeight for as long as the URL bar was
  // showing; it is dvh now). Measuring stays correct across all of that.
  //
  // Written straight to the element rather than through state: the custom
  // properties have to be in place before the closed state's first paint, and
  // re-measuring on resize should not cost a render.
  const applyMorph = useCallback(() => {
    const button = buttonRef.current
    const panel = panelRef.current
    if (!button || !panel) return

    // Read rather than hardcoded, so the morph tracks the button's rounding
    // (including a caller's className).
    const cardRadius = parseFloat(getComputedStyle(button).borderTopLeftRadius) || 0
    const morph = morphStyle(measureBox(button), measureBox(panel), cardRadius)

    // No usable geometry. Setting `none` explicitly leaves the panel to appear
    // under the card-face mask — a plain fade, worse than the morph but intact.
    panel.style.setProperty('--panel-transform', morph?.transform ?? 'none')
    panel.style.setProperty('--panel-radius', morph?.radius ?? '0px')
  }, [])

  // Closing pops the entry only once the panel has left the DOM. A pop re-renders the
  // router's tree, and one landing as the leave starts makes headlessui find no
  // transition and drop the panel at full size: no shrink at all.
  const popPending = useRef(false)
  const popIfClosed = useCallback(() => {
    if (!popPending.current || panelRef.current) return
    popPending.current = false
    // Gone because something else navigated: that entry isn't ours to pop.
    if (window.location.pathname === url) void navigate(-1)
  }, [navigate, url])

  // Closed again mid-open, headlessui can lose track of the reversed transition and
  // keep the dialog mounted for good. The panel's own shrink ending is the truth:
  // still here a moment later (the mask outlives it by MASK_MS - PANEL_MS), drop it.
  const [dialogKey, setDialogKey] = useState(0)
  const [shrunk, setShrunk] = useState(false)
  if (shrunk && isOpen) setShrunk(false)
  useEffect(() => {
    if (!shrunk) return
    const timer = setTimeout(() => {
      setShrunk(false)
      if (panelRef.current) setDialogKey(key => key + 1)
    }, 150)
    return () => clearTimeout(timer)
  }, [shrunk])
  const handlePanelTransitionEnd = (event: TransitionEvent<HTMLDivElement>) => {
    if (isOpen || event.target !== event.currentTarget) return
    // Opacity is what the panel animates under reduced motion.
    if (event.propertyName === (reducedMotion ? 'opacity' : 'transform')) setShrunk(true)
  }

  const setPanelRef = useCallback((node: HTMLDivElement | null) => {
    panelRef.current = node

    // Measured here rather than from an effect keyed on isOpen, because the
    // dialog portals its panel in a later commit than the one that opened it —
    // an effect keyed on isOpen runs while this ref is still null and would
    // never fire again. A ref callback runs during commit, so the custom
    // properties are still in place before the closed state is painted.
    if (node !== null) applyMorph()
    else popIfClosed()
  }, [applyMorph, popIfClosed])

  // A restored sheet was measured while the rail was still arriving: again as it leaves.
  useLayoutEffect(() => (restored ? applyMorph : undefined), [restored, applyMorph])

  // Double-tap in one frame, or a card tapped while its pop is still landing: one entry only.
  const openingRef = useRef(false)
  useEffect(() => {
    openingRef.current = false
    if (onEntry && tapped === 'cancel') {
      setTapped('close')
      popPending.current = true
      popIfClosed()
    } else if (!onEntry) {
      // Some other navigation won: nothing of ours is coming.
      setTapped(null)
    }
    // Once per entry, not per tap.
  }, [location.key])
  const handleOpen = () => {
    if (openingRef.current || onEntry) return
    openingRef.current = true
    setTapped('open')
    void navigate(url, { state: SHEET_ENTRY, preventScrollReset: true })
  }

  const handleClose = () => {
    if (!isOpen) return
    setTapped(onEntry ? 'close' : 'cancel')
    popPending.current = onEntry
  }

  // Rotation, a resize, or the soft keyboard (the search sheet focuses its input
  // 250ms in) all move the boxes the morph was derived from, and a stale
  // transform means the shrink lands somewhere the card no longer is. Bound to
  // the open state only: recomputing during the leave would jump the target
  // mid-shrink.
  useEffect(() => {
    if (!isOpen) return

    window.addEventListener('resize', applyMorph)
    window.addEventListener('orientationchange', applyMorph)
    return () => {
      window.removeEventListener('resize', applyMorph)
      window.removeEventListener('orientationchange', applyMorph)
    }
  }, [isOpen, applyMorph])

  return (
    <>
      <button
        type="button"
        className={clsx(
          'p-4 rounded-xl shadow-2xs w-screen h-screen max-w-42 max-h-32 border-2 flex flex-col relative overflow-clip select-none text-left cursor-pointer scale-100 lg:hover:scale-105 transition-transform transform-gpu ease-in-out shrink-0',
          accent ? clsx(ACCENT_BG, 'text-white border-brand') : 'bg-paper border-card-edge',
          className
        )}
        onClick={handleOpen}
        ref={buttonRef}
      >
        {/* Plain transitions, not headlessui's: closed again mid-open, those lose
            track and leave the card blank.

            The delays are the reveal on close: the panel lands as a blank card
            (~120ms on the iOS curve) and crossfades out from 150ms, so the text
            and icon slide in as it clears. Without them they finish hidden under
            the panel and the reveal never shows.

            Title and subtitle travel the same fixed distance (enough to clear
            the subtitle, the lower of the two) so they move as one block. As
            percentages of their own heights they travelled different distances
            and crossed each other mid-slide. */}
        <div className={clsx(
          'absolute -bottom-5 -right-5 rounded-full p-4 z-[1]',
          FACE,
          isOpen ? 'translate-y-full' : 'delay-200',
          accent ? 'bg-white/20' : 'bg-slate-100'
        )}
        >
          <div className={clsx(FACE, isOpen ? 'translate-y-4' : 'delay-200')}>
            {icon}
          </div>
        </div>
        <b className={clsx('z-[2]', FACE, isOpen ? '-translate-y-20' : 'delay-150')}>
          {title}
        </b>
        <span className={clsx('leading-tight z-[2]', FACE, isOpen ? '-translate-y-20' : 'delay-150')}>
          {subtitle}
        </span>
      </button>
      <Dialog key={dialogKey} open={isOpen} onClose={handleClose} className="relative z-modal">
        <DialogBackdrop transition className={clsx('fixed inset-0 bg-ground/90 duration-200 ease-out', !restored && 'data-closed:opacity-0')} />
        <div className="fixed inset-0 flex w-screen">
          <DialogPanel
            ref={setPanelRef}
            transition
            onTransitionEnd={handlePanelTransitionEnd}
            style={{
              '--panel-ms': `${PANEL_MS}ms`,
              '--panel-ease': `cubic-bezier(${PANEL_EASE.join(', ')})`,
              '--land-fade-ms': `${LAND_FADE_MS}ms`
            } as CSSProperties}
            className={clsx(
              // h-dvh, not h-screen: 100vh is the large viewport, so the bottom
              // of a `h-full` scroller inside this panel (search-content,
              // settings-sheet) sat under a bottom browser toolbar and could
              // not be scrolled into view. Safe for the morph because it
              // measures the panel's real box rather than assuming one — see
              // applyMorph above.
              'overflow-hidden relative w-screen h-dvh mt-auto transform-gpu ease-[var(--panel-ease)] rounded-none origin-top-left',
              // Named rather than transition-all: the only properties that ever animate here.
              'transition-[transform,border-radius,opacity] duration-[var(--panel-ms)]',
              !restored && (reducedMotion
                ? 'data-closed:opacity-0'
                : clsx(
                    'data-closed:transform-[var(--panel-transform,none)] data-closed:rounded-[var(--panel-radius,var(--radius-xl))]',
                    // Closing only: crossfade the landed panel into the card (see
                    // LAND_FADE_MS). It lands as a face-less copy of the card, so
                    // without this the text and icon popped in the frame it
                    // unmounted. Each list follows the transition-property order
                    // above (transform, border-radius, opacity).
                    'data-leave:data-closed:opacity-0',
                    'data-leave:[transition-duration:var(--panel-ms),var(--panel-ms),var(--land-fade-ms)]',
                    'data-leave:[transition-delay:0ms,0ms,calc(var(--panel-ms)-var(--land-fade-ms))]',
                    'data-leave:[transition-timing-function:var(--panel-ease),var(--panel-ease),linear]'
                  ))
            )}
          >
            {/* Its own stacking context, so nothing a sheet z-indexes can paint
                over the masks below. The search header is sticky with z-[2],
                and without this it sat squashed on top of the mask for the
                whole morph in both directions. */}
            <div className="relative isolate h-full">
              {children}
            </div>
            <Transition show={isOpen} appear={!restored}>
              <div
                style={{ '--mask-ms': `${MASK_MS}ms` } as CSSProperties}
                className={clsx(
                  // Both directions resolve their colour early and let the morph
                  // carry the rest. Opening holds the card face flat over the
                  // first ~75ms, which is the window where the panel is still
                  // scaled enough to visibly distort its content, then clears in
                  // 150ms instead of trailing a tint over an already full-size
                  // sheet. Closing front-loads the curve so the face is opaque
                  // within ~60ms of the shrink starting — without which the
                  // panel sits at scale 0.61/0.42 behind a mask only 31% opaque
                  // and you watch the text distort.
                  'block w-screen h-dvh absolute top-0 opacity-0 pointer-events-none data-closed:opacity-100 transition-opacity duration-[var(--mask-ms)] data-enter:delay-50 data-enter:duration-100 data-leave:ease-[cubic-bezier(0,0.95,0.2,1)] bg-paper'
                )}
              />
            </Transition>
            {/* The accent colour rides its own layer over the white mask, with
                its opacity tied to the panel's size (TINT_IN/OUT_EASE, same
                duration as the panel). Folded into the mask it could only be
                pink everywhere or nowhere: a pink mask was a wash across most of
                the screen, a white one turned the card white on frame 0. Not
                under reduced motion: the panel is fullscreen from frame 0
                there, so the tint would just wash the whole screen pink. */}
            {accent && !reducedMotion && (
              <Transition show={isOpen} appear={!restored}>
                <div
                  style={{ '--tint-in': TINT_IN_EASE, '--tint-out': TINT_OUT_EASE } as CSSProperties}
                  className={clsx(
                    'block w-screen h-dvh absolute top-0 opacity-0 pointer-events-none data-closed:opacity-100 transition-opacity duration-[var(--panel-ms)] data-enter:ease-[var(--tint-in)] data-leave:ease-[var(--tint-out)]',
                    ACCENT_BG
                  )}
                />
              </Transition>
            )}
          </DialogPanel>
        </div>
      </Dialog>
    </>
  )
}
