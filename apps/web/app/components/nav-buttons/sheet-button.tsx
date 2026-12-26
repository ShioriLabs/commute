import { Dialog, DialogBackdrop, DialogPanel, Transition } from '@headlessui/react'
import clsx from 'clsx'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type TransitionEvent } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { cubicBezierAt, linearEasing, measureBox, morphStyle, type CubicBezier } from 'utils/morph'
import { useReducedMotion } from '~/hooks/reduced-motion'
import { isSheetEntry, SHEET_ENTRY } from './sheet-entry'

interface Props {
  /** Home's child route for this sheet ('/search', '/settings'). */
  url: string
  /** Bold first line. Size the icon with classes on it. */
  title: string
  subtitle: ReactNode
  icon: ReactNode
  className?: string
  /** Pink instead of white, for the primary card. */
  accent?: boolean
  /** The sheet. Close it with CloseButton. */
  children: ReactNode
}

// A rail card that grows into a fullscreen sheet. The router owns the history, see sheet-entry.ts.

/** The accent card, and its tint in the morph. */
const ACCENT_BG = 'bg-brand'
/** Slides out as the sheet opens and back as it lands. */
const FACE = 'ease-in-out transition-transform transform-gpu duration-200 motion-reduce:translate-y-0'

// The morph's timing. Derive each from the others, or the animation breaks.

/** Card to fullscreen. */
const PANEL_MS = 250
/** --ease-ios-spring as numbers, for the tint. Keep in step with app.css. */
const PANEL_EASE: CubicBezier = [0.36, 0.66, 0.04, 1]

/**
 * Tint by the panel's size, not the clock, or the colour lags the shape. The power keeps pink to
 * the card's end. Opening is 1 - (1 - p)^n, closing p^n.
 */
const TINT_POWER = 4
const TINT_IN_EASE = linearEasing(x => 1 - (1 - cubicBezierAt(PANEL_EASE, x)) ** TINT_POWER)
const TINT_OUT_EASE = linearEasing(x => cubicBezierAt(PANEL_EASE, x) ** TINT_POWER)

/** Fade the landed panel into the card. Linear, starting at about 97% landed; later leaves a blank card. */
const LAND_FADE_MS = 100

/** Must outlast PANEL_MS, or the sheet shows again mid-shrink. */
const MASK_MS = PANEL_MS + 50

export default function SheetButton({ url, title, subtitle, icon, className, accent = false, children }: Props) {
  const location = useLocation()
  const navigate = useNavigate()
  const onEntry = location.pathname === url && isSheetEntry(location)
  // Start on the tap, before the route loads. `cancel`: closed before its entry arrived.
  const [tapped, setTapped] = useState<'open' | 'close' | 'cancel' | null>(null)
  if ((tapped === 'open' && onEntry) || (tapped === 'close' && !onEntry)) setTapped(null)
  const isOpen = tapped === 'open' || (onEntry && tapped === null)
  // Already open when home mounts, so show it without the morph.
  const [restored, setRestored] = useState(onEntry)
  if (restored && !isOpen) setRestored(false)

  const reducedMotion = useReducedMotion()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)

  /**
   * Map the panel onto the card. Measure the panel, never assume its box. Write to the element,
   * since it must be set before the first paint.
   */
  const applyMorph = useCallback(() => {
    const button = buttonRef.current
    const panel = panelRef.current
    if (!button || !panel) return

    // Read from the button.
    const cardRadius = parseFloat(getComputedStyle(button).borderTopLeftRadius) || 0
    const morph = morphStyle(measureBox(button), measureBox(panel), cardRadius)

    // No size to grow from: a plain fade.
    panel.style.setProperty('--panel-transform', morph?.transform ?? 'none')
    panel.style.setProperty('--panel-radius', morph?.radius ?? '0px')
  }, [])

  // Go back only once the panel is gone, or headlessui drops it without the shrink.
  const popPending = useRef(false)
  const popIfClosed = useCallback(() => {
    if (!popPending.current || panelRef.current) return
    popPending.current = false
    // Something else navigated, so the entry isn't ours.
    if (window.location.pathname === url) void navigate(-1)
  }, [navigate, url])

  // Closed mid-open, headlessui can keep the dialog mounted. Drop it if it is still here after the shrink.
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
    // Reduced motion animates opacity.
    if (event.propertyName === (reducedMotion ? 'opacity' : 'transform')) setShrunk(true)
  }

  const setPanelRef = useCallback((node: HTMLDivElement | null) => {
    panelRef.current = node

    // Measure in the ref; the panel mounts after effects have run.
    if (node !== null) applyMorph()
    else popIfClosed()
  }, [applyMorph, popIfClosed])

  // Measured while the rail was arriving, so measure again on leaving.
  useLayoutEffect(() => (restored ? applyMorph : undefined), [restored, applyMorph])

  // One entry, even on a double tap.
  const openingRef = useRef(false)
  useEffect(() => {
    openingRef.current = false
    if (onEntry && tapped === 'cancel') {
      setTapped('close')
      popPending.current = true
      popIfClosed()
    } else if (!onEntry) {
      // Another navigation won.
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

  // Measure again on any resize, but never while closing.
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
        {/* Plain transitions; headlessui's get lost when closed mid-open. The delays show the face as the panel clears. Move title and subtitle by the same distance, or they cross. */}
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
              // h-dvh, or a browser toolbar covers the bottom.
              'overflow-hidden relative w-screen h-dvh mt-auto transform-gpu ease-[var(--panel-ease)] rounded-none origin-top-left',
              // Only what animates.
              'transition-[transform,border-radius,opacity] duration-[var(--panel-ms)]',
              !restored && (reducedMotion
                ? 'data-closed:opacity-0'
                : clsx(
                    'data-closed:transform-[var(--panel-transform,none)] data-closed:rounded-[var(--panel-radius,var(--radius-xl))]',
                    // Closing only: fade into the card, see LAND_FADE_MS. Same order as transition-property.
                    'data-leave:data-closed:opacity-0',
                    'data-leave:[transition-duration:var(--panel-ms),var(--panel-ms),var(--land-fade-ms)]',
                    'data-leave:[transition-delay:0ms,0ms,calc(var(--panel-ms)-var(--land-fade-ms))]',
                    'data-leave:[transition-timing-function:var(--panel-ease),var(--panel-ease),linear]'
                  ))
            )}
          >
            {/* Isolate, or the sticky header paints over the masks. */}
            <div className="relative isolate h-full">
              {children}
            </div>
            <Transition show={isOpen} appear={!restored}>
              <div
                style={{ '--mask-ms': `${MASK_MS}ms` } as CSSProperties}
                className={clsx(
                  // Opening hides the squashed content for 75ms. Closing covers it within 60ms.
                  'block w-screen h-dvh absolute top-0 opacity-0 pointer-events-none data-closed:opacity-100 transition-opacity duration-[var(--mask-ms)] data-enter:delay-50 data-enter:duration-100 data-leave:ease-[cubic-bezier(0,0.95,0.2,1)] bg-paper'
                )}
              />
            </Transition>
            {/* The accent on its own layer, tied to the panel's size. Not under reduced motion, where it would cover the screen. */}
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
