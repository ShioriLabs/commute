import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, useTransition, type MutableRefObject, type ReactNode } from 'react'
import clsx from 'clsx'
import { PEEK_FRACTION, type SnapState } from './constants'
import { FloatingHeader, MapWash, SheetColour } from './floating'
import { useSheetGestures } from './gestures'
import { lineHeaderDivider, lineHeaderTint } from 'utils/line-header-tint'
import { barProgress, PAGE_BAR_PX } from '../page-header'

export { PEEK_FRACTION }
export { DOCK_CENTRE_PX }

const FULL_FRACTION = 0.9
const OPEN_HOLD_MS = 200
const SHEET_FADE_PX = 32
// Keep map.tsx's DOCK_RESERVE_PX in step.
const DOCK_CENTRE_PX = 16
const LERP_TAU = 80
const NOMINAL_FRAME_MS = 1000 / 60

const SheetSnapContext = createContext<SnapState | null>(null)
export function useSheetSnap(): SnapState | null {
  return useContext(SheetSnapContext)
}

function useLatest<T>(value: T) {
  const ref = useRef(value)
  useEffect(() => {
    ref.current = value
  })
  return ref
}

export interface BottomSheetProps {
  open: boolean
  onClose: () => void
  onDismissStart?: () => void
  ariaLabel: string
  // Read when `open` flips true only.
  initialSnap?: 'peek' | 'full'
  header: (close: () => void) => ReactNode
  children: (ready: boolean) => ReactNode
  floatingHeader?: { tints: readonly string[] }
  // With a floating header: the page's large title, at the top of the body. The sheet then rises to the screen top.
  pageTitle?: ReactNode
  // The sheet's collapsed state on the map (the fare chip): drawn over the sheet below peek height,
  // moved by --chip-q (height / peek) onto [data-open-twin] in the body, which takes over at peek.
  morphFrom?: ReactNode
  // Lets a drag that starts on the collapsed state drive the sheet's height.
  externalDragRef?: MutableRefObject<ExternalDrag | null>
  headerDivider?: boolean
  // A line's colour: tints the header region (not with a floating header,
  // whose scrim is already the line's).
  headerTint?: string
  onFloatingHeaderHeight?: (px: number) => void
  dock?: ReactNode
  onFrame?: (heightPx: number, progress: number, dockCentreY: number | null, otwTarget: DockTarget | null) => void
}

// Layout offset from `root`, ignoring transforms, so a morph in flight never skews it.
function layoutOffset(el: HTMLElement, root: HTMLElement): { x: number, y: number } {
  let x = 0
  let y = 0
  let node: HTMLElement | null = el
  while (node && node !== root) {
    x += node.offsetLeft
    y += node.offsetTop
    const parent: Element | null = node.offsetParent
    if (!parent || !root.contains(parent)) {
      // offsetParent skipped past root: express what's left relative to root.
      const r = root.getBoundingClientRect()
      const p = parent?.getBoundingClientRect() ?? { left: 0, top: 0 }
      return { x: x + p.left - r.left, y: y + p.top - r.top }
    }
    node = parent as HTMLElement
  }
  return { x, y }
}

function morphScale(from: HTMLElement, to: HTMLElement): number {
  const fromHeading = from.matches('h1, h2') ? from : from.querySelector<HTMLElement>('h1, h2')
  const toHeading = to.matches('h1, h2') ? to : to.querySelector<HTMLElement>('h1, h2')
  if (fromHeading && toHeading) return parseFloat(getComputedStyle(toHeading).fontSize) / parseFloat(getComputedStyle(fromHeading).fontSize)
  // Text that may wrap: height would count lines, the font size doesn't.
  if (from.hasAttribute('data-morph-text') || to.hasAttribute('data-morph-text')) {
    return parseFloat(getComputedStyle(to).fontSize) / parseFloat(getComputedStyle(from).fontSize)
  }
  return from.offsetHeight > 0 ? to.offsetHeight / from.offsetHeight : 1
}

/*
 * Pairs [data-morph] pieces of the floating header with the page title's, and
 * writes each peek piece's distance to its page spot. The page title's root
 * sits at the screen's top-left at full, the header's at all times.
 */
function measureMorphs(header: HTMLElement, block: HTMLElement) {
  const headerRoot = header.closest<HTMLElement>('[data-floating-header]') ?? header
  for (const from of header.querySelectorAll<HTMLElement>('[data-morph]')) {
    const to = block.querySelector<HTMLElement>(`[data-morph="${from.dataset.morph}"]`)
    if (!to) {
      from.style.removeProperty('--morph-x')
      from.style.removeProperty('--morph-y')
      from.style.removeProperty('--morph-s')
      from.dataset.morphUnpaired = ''
      continue
    }
    delete from.dataset.morphUnpaired
    const a = layoutOffset(from, headerRoot)
    const b = layoutOffset(to, block)
    from.style.setProperty('--morph-x', `${b.x - a.x}px`)
    from.style.setProperty('--morph-y', `${b.y - a.y}px`)
    from.style.setProperty('--morph-s', String(morphScale(from, to)))
  }
}

/** A page-row button's screen rect once the sheet is at full. */
export interface DockTarget { x: number, y: number, w: number, h: number }

/*
 * Pairs the dock's pills with the docked page row's buttons (data-dock-morph)
 * and writes each pill's start and end size; the dock root rides down by the
 * row's distance from the dock centre. Returns the row OTW's rect for a pill
 * that lives outside the sheet (the map's), or null.
 */
function measureDock(sheet: HTMLElement, body: HTMLElement, slot: HTMLElement | null, layers: HTMLElement): DockTarget | null {
  // From screen rects, not offsetTop (whole pixels: a half-pixel jump at the swap), with the
  // translates in between taken back out. At full only the body's lift over the drag strip remains.
  const sheetBox = sheet.getBoundingClientRect()
  const targetOf = (el: HTMLElement): DockTarget => {
    const box = el.getBoundingClientRect()
    let tx = 0
    let ty = 0
    for (let node: HTMLElement | null = el; node && node !== sheet; node = node.parentElement) {
      const [x = '0', y = '0'] = getComputedStyle(node).translate.split(' ')
      tx += parseFloat(x) || 0
      ty += parseFloat(y) || 0
    }
    return { x: box.left - sheetBox.left - tx, y: box.top - sheetBox.top - ty - SHEET_FADE_PX, w: box.width, h: box.height }
  }
  const rowOtw = body.querySelector<HTMLElement>('[data-docked-page-row] [data-dock-morph="otw"]')
  const rowPin = body.querySelector<HTMLElement>('[data-docked-page-row] [data-dock-morph="pin"]')
  if (!rowOtw && !rowPin) {
    delete layers.dataset.dockMorphReady
    return null
  }
  layers.dataset.dockMorphReady = ''
  const otwTarget = rowOtw ? targetOf(rowOtw) : null
  const root = slot?.querySelector<HTMLElement>('[data-dock-root]')
  if (!root) return otwTarget
  // Natural pill sizes, with the morph's sizing off for the read.
  root.dataset.dockMeasuring = ''
  const pieces: Array<[HTMLElement | null, DockTarget | null]> = [
    [root.querySelector<HTMLElement>('[data-dock-otw]'), otwTarget],
    [root.querySelector<HTMLElement>('[data-dock-pin]'), rowPin ? targetOf(rowPin) : null]
  ]
  let dy: number | null = null
  for (const [piece, target] of pieces) {
    if (!piece) continue
    if (!target) {
      piece.dataset.dockUnpaired = ''
      continue
    }
    delete piece.dataset.dockUnpaired
    piece.style.setProperty('--from-w', `${piece.offsetWidth}px`)
    piece.style.setProperty('--from-h', `${piece.offsetHeight}px`)
    piece.style.setProperty('--to-w', `${target.w}px`)
    piece.style.setProperty('--to-h', `${target.h}px`)
    dy ??= target.y + target.h / 2 - DOCK_CENTRE_PX
  }
  delete root.dataset.dockMeasuring
  root.style.setProperty('--dock-dy', `${dy ?? 0}px`)
  // The map's pill stands in for a hidden dock OTW only.
  return root.querySelector('[data-dock-otw]') ? null : otwTarget
}

export interface ExternalDrag {
  start: (clientY: number) => void
  move: (clientY: number, t: number) => void
  end: () => void
}

export default function BottomSheet({ open, onClose, onDismissStart, ariaLabel, initialSnap, header, children, floatingHeader, onFloatingHeaderHeight, dock, onFrame, headerDivider = true, headerTint, pageTitle, morphFrom, externalDragRef }: BottomSheetProps) {
  const [snap, setSnap] = useState<SnapState>('closed')
  const [viewportH, setViewportH] = useState(0)
  // The body renders as a transition on open while the slide holds at the
  // bottom, up to OPEN_HOLD_MS. Rendering it any other way (sync, on landing,
  // mid-slide, hidden) either dropped frames or showed the skeleton.
  const [contentReady, setContentReady] = useState(false)
  const [holdExpired, setHoldExpired] = useState(false)
  const [, startContentTransition] = useTransition()
  const sheetRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  // Wraps every layer (display: contents) so CSS variables reach them all.
  const layersRef = useRef<HTMLDivElement>(null)
  // The only source of truth for height. A state mirror flashes stale values
  // on release, because the map re-renders mid-drag.
  const heightRef = useRef(0)

  const initialSnapRef = useLatest(initialSnap)
  const onFloatingHeaderHeightRef = useLatest(onFloatingHeaderHeight)
  const onFrameRef = useLatest(onFrame)
  const onDismissStartRef = useLatest(onDismissStart)
  const onCloseRef = useLatest(onClose)

  const morphActive = open && !!morphFrom
  useEffect(() => {
    if (!open) {
      setSnap('closed')
      return
    }
    setContentReady(false)
    setHoldExpired(false)
    setSnap(initialSnapRef.current ?? 'peek')
    startContentTransition(() => setContentReady(true))
    const timer = window.setTimeout(() => setHoldExpired(true), OPEN_HOLD_MS)
    return () => window.clearTimeout(timer)
  }, [open, initialSnapRef])

  useLayoutEffect(() => {
    const update = () => setViewportH(window.innerHeight)
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])

  const floatingRef = useRef<HTMLDivElement>(null)
  const [floatingPx, setFloatingPx] = useState(0)
  const hasFloating = !!floatingHeader
  const pageMode = hasFloating && !!pageTitle
  useLayoutEffect(() => {
    const node = floatingRef.current
    if (!hasFloating || !node) return
    const observer = new ResizeObserver(() => {
      setFloatingPx(node.offsetHeight)
      onFloatingHeaderHeightRef.current?.(node.offsetHeight)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [hasFloating, open, viewportH, onFloatingHeaderHeightRef])

  const peekPx = Math.round(viewportH * PEEK_FRACTION)
  const fullPx = Math.round(pageMode
    ? viewportH
    : hasFloating && floatingPx > 0
      ? Math.min(viewportH * FULL_FRACTION, viewportH - floatingPx)
      : viewportH * FULL_FRACTION)
  const holding = open && snap !== 'closed' && !contentReady && !holdExpired
  const targetPx = holding ? 0 : snap === 'full' ? fullPx : snap === 'peek' ? peekPx : 0

  const dockSlotRef = useRef<HTMLDivElement>(null)
  const otwTargetRef = useRef<DockTarget | null>(null)
  // Read through a ref: the lerp loop keeps the applyHeight it started with,
  // and a stale fullPx would jump when the floating header resizes mid-slide.
  const geometryRef = useRef({ peekPx, fullPx, viewportH, floatingPx, open })
  geometryRef.current = { peekPx, fullPx, viewportH, floatingPx, open }
  // Writes to the DOM directly, never through React state, so frames don't
  // re-render the body.
  const applyHeight = (h: number) => {
    heightRef.current = h
    const { peekPx, fullPx, viewportH, open } = geometryRef.current
    const p = Math.max(0, Math.min(1, (h - peekPx) / Math.max(1, fullPx - peekPx)))
    if (sheetRef.current) sheetRef.current.style.transform = `translateY(${fullPx - h}px)`
    const layers = layersRef.current?.style
    layers?.setProperty('--sheet-progress', String(p))
    layers?.setProperty('--sheet-h', `${h}px`)
    layers?.setProperty('--vh', `${viewportH}px`)
    layers?.setProperty('--peek-h', `${peekPx}px`)
    layers?.setProperty('--chip-q', String(Math.max(0, Math.min(1, h / Math.max(1, peekPx)))))
    layers?.setProperty('--sheet-top', `${Math.max(0, viewportH - h)}px`)
    // Closed sheets stay mounted and re-apply 0 on render; only the open one reports.
    if (open && onFrameRef.current) {
      const dock = dockSlotRef.current?.getBoundingClientRect()
      onFrameRef.current(h, p, dock ? dock.top + dock.height / 2 : null, otwTargetRef.current)
    }
  }

  // Re-apply before paint on every render, or the render after release
  // paints one frame at the pre-drag position.
  useLayoutEffect(() => {
    applyHeight(heightRef.current)
  })

  // Guards against the initial-mount close firing onDismissStart/onClose.
  const wasOpenRef = useRef(false)
  useEffect(() => {
    if (snap !== 'closed') wasOpenRef.current = true
    else if (wasOpenRef.current) onDismissStartRef.current?.()
  }, [snap, onDismissStartRef])

  const lerpWakeRef = useRef<() => void>(() => {})

  const { isGesturing, sheetHandlers, headerTapHandlers, externalDrag } = useSheetGestures({
    sheetRef, bodyRef, heightRef, applyHeight, lerpWakeRef, snap, setSnap, open, viewportH, peekPx, fullPx
  })

  // Parks while a gesture owns the height and once settled; lerpWakeRef restarts it.
  useEffect(() => {
    if (viewportH === 0) return
    let raf = 0
    let scheduled = false
    // On the rAF clock, reset only on a wake: resetting on every reschedule
    // made step sizes wander, a stutter with no dropped frames.
    let last: number | null = null
    const requestTick = () => {
      if (scheduled) return
      scheduled = true
      raf = requestAnimationFrame(tick)
    }
    const schedule = () => {
      if (scheduled) return
      last = null
      requestTick()
    }
    const tick = (now: number) => {
      scheduled = false
      const dt = last === null ? NOMINAL_FRAME_MS : Math.min(64, Math.max(0, now - last))
      last = now
      if (isGesturing()) return
      const current = heightRef.current
      const delta = targetPx - current
      if (Math.abs(delta) < 0.5) {
        if (current !== targetPx) applyHeight(targetPx)
        // Not while holding: that would mount the body synchronously.
        if (snap !== 'closed' && !holding) setContentReady(true)
        if (snap === 'closed' && current <= 0.5 && wasOpenRef.current) {
          wasOpenRef.current = false
          onCloseRef.current()
        }
        return
      }
      applyHeight(current + delta * (1 - Math.exp(-dt / LERP_TAU)))
      requestTick()
    }
    lerpWakeRef.current = schedule
    schedule()
    return () => {
      lerpWakeRef.current = () => {}
      cancelAnimationFrame(raf)
    }
  }, [targetPx, snap, viewportH])

  const handleClose = useCallback(() => setSnap('closed'), [])

  const pageShiftRef = useRef<HTMLDivElement>(null)
  const pageTitleRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const block = pageTitleRef.current
    const header = floatingRef.current
    if (!pageMode || !block || !header) return
    const update = () => {
      layersRef.current?.style.setProperty('--page-title-h', `${block.offsetHeight}px`)
      measureMorphs(header, block)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(block)
    observer.observe(header)
    // Content can change in place (an Arah switch, data at the same height).
    let raf = 0
    const mutations = new MutationObserver(() => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(update)
    })
    const watch = { childList: true, subtree: true, characterData: true }
    mutations.observe(block, watch)
    mutations.observe(header, watch)
    return () => {
      observer.disconnect()
      mutations.disconnect()
      cancelAnimationFrame(raf)
    }
  }, [pageMode, open, viewportH])

  const hasDock = !!dock
  useLayoutEffect(() => {
    if (!externalDragRef) return
    externalDragRef.current = {
      start: (clientY) => {
        // The finger leads from the first frame; the open hold would pin the sheet at 0.
        setHoldExpired(true)
        externalDrag.start(clientY)
      },
      move: externalDrag.move,
      end: externalDrag.end
    }
  })
  useEffect(() => () => {
    if (externalDragRef) externalDragRef.current = null
  }, [externalDragRef])

  // Where the twins sit inside the sheet; below peek the body is unmoved, so on screen
  // they are at (vh - sheet height) + this, which the ghost tracks per frame in CSS.
  useLayoutEffect(() => {
    const sheet = sheetRef.current
    const body = bodyRef.current
    const layers = layersRef.current
    if (!morphActive || !sheet || !body || !layers) return
    const update = () => {
      for (const key of ['card', 'pair']) {
        const twin = body.querySelector<HTMLElement>(`[data-open-twin="${key}"]`)
        if (!twin) continue
        const { x, y } = layoutOffset(twin, sheet)
        layers.style.setProperty(`--twin-${key}-x`, `${x}px`)
        layers.style.setProperty(`--twin-${key}-offy`, `${y}px`)
        layers.style.setProperty(`--twin-${key}-w`, `${twin.offsetWidth}px`)
        layers.style.setProperty(`--twin-${key}-h`, `${twin.offsetHeight}px`)
      }
      // The box's colours come from its surroundings (tinted sheets remap stone/slate), which the ghost is outside of.
      const card = body.querySelector<HTMLElement>('[data-open-twin="card"]')
      if (card) {
        const style = getComputedStyle(card)
        layers.style.setProperty('--twin-card-bg', style.backgroundColor)
        layers.style.setProperty('--twin-card-border', style.borderTopColor)
        layers.toggleAttribute('data-open-twin-tinted', !!card.closest('[data-tinted-boxes]'))
      }
    }
    update()
    const observer = new MutationObserver(() => requestAnimationFrame(update))
    observer.observe(body, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [morphActive, contentReady, viewportH, fullPx, hasFloating])

  useLayoutEffect(() => {
    const sheet = sheetRef.current
    const body = bodyRef.current
    const layers = layersRef.current
    if (!pageMode || !hasDock || !sheet || !body || !layers) return
    const update = () => {
      otwTargetRef.current = measureDock(sheet, body, dockSlotRef.current, layers)
    }
    update()
    let raf = 0
    const schedule = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(update)
    }
    const mutations = new MutationObserver(schedule)
    mutations.observe(body, { childList: true, subtree: true })
    if (dockSlotRef.current) mutations.observe(dockSlotRef.current, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-otw-open', 'data-saved'] })
    const resize = new ResizeObserver(schedule)
    resize.observe(sheet)
    return () => {
      mutations.disconnect()
      resize.disconnect()
      cancelAnimationFrame(raf)
      otwTargetRef.current = null
    }
  }, [pageMode, hasDock, open, viewportH])

  const handlePageScroll = useCallback((event: React.UIEvent<HTMLDivElement>) => {
    const body = event.currentTarget
    const title = pageTitleRef.current?.querySelector('[data-page-title]')
    const bottom = title ? title.getBoundingClientRect().bottom - body.getBoundingClientRect().top + body.scrollTop : 0
    layersRef.current?.style.setProperty('--bar-p', String(title ? barProgress(body.scrollTop, bottom) : 0))
  }, [])

  if (!open || viewportH === 0) return null

  const closed = snap === 'closed'

  return (
    <SheetSnapContext.Provider value={snap}>
      <div ref={layersRef} className="contents" data-open-morphing={morphActive || undefined}>
        {morphActive && morphFrom
          ? (
              <div aria-hidden data-open-ghost className="fixed inset-0 pointer-events-none" style={{ zIndex: 'calc(var(--z-index-detail-surface) + 2)' }}>
                { morphFrom }
              </div>
            )
          : null}
        {floatingHeader
          ? (
              <>
                <MapWash tints={floatingHeader.tints} closed={closed} />
                <FloatingHeader
                  headerRef={floatingRef}
                  tints={floatingHeader.tints}
                  closed={closed}
                  headerPx={floatingPx}
                  pageMode={pageMode}
                  full={snap === 'full'}
                  tapHandlers={headerTapHandlers}
                >
                  {header(handleClose)}
                </FloatingHeader>
              </>
            )
          : null}
        <div
          className="fixed inset-0 bg-black"
          style={{
            zIndex: 'calc(var(--z-index-detail-surface) - 1)',
            opacity: 'calc(var(--sheet-progress, 0) * 0.35)',
            pointerEvents: snap === 'full' ? 'auto' : 'none'
          }}
          onClick={handleClose}
          aria-hidden
        />

        <div
          ref={sheetRef}
          className={clsx(
            'fixed inset-x-0 bottom-0 z-detail-surface flex flex-col',
            floatingHeader ? 'isolate' : 'bg-white rounded-t-2xl shadow-2xl'
          )}
          style={{
            ...(floatingHeader ? { '--jump-bar-bg': 'oklch(100% 0 0 / 0.55)' } : {}),
            // Always full height and translated, so dragging never relayouts the body.
            height: fullPx,
            willChange: 'transform',
            // Native pan-y would steal the pointer stream mid-drag.
            touchAction: 'none'
          }}
          {...sheetHandlers}
          role="dialog"
          aria-label={ariaLabel}
        >
          {floatingHeader ? <SheetColour tints={floatingHeader.tints} /> : null}
          {dock
            ? (
                <div
                  ref={dockSlotRef}
                  className={clsx(
                    'absolute inset-x-0 px-4 transition-opacity duration-300 ease-ios-spring motion-reduce:transition-none',
                    !floatingHeader && 'pb-3'
                  )}
                  style={{
                    opacity: closed ? 0 : 1,
                    ...(floatingHeader
                      ? { bottom: `calc(100% - ${DOCK_CENTRE_PX}px)`, translate: '0 50%' }
                      : { bottom: '100%' })
                  }}
                >
                  <div data-dock-fade style={{ pointerEvents: snap === 'full' ? 'none' : undefined }}>
                    {dock}
                  </div>
                </div>
              )
            : null}
          <div
            data-sheet-handle
            className={clsx(
              'shrink-0 px-6 cursor-grab active:cursor-grabbing select-none',
              !floatingHeader && 'pt-3 pb-4',
              !floatingHeader && headerDivider && 'border-b',
              !floatingHeader && headerDivider && !headerTint && 'border-slate-100',
              !floatingHeader && headerTint && 'rounded-t-2xl'
            )}
            style={floatingHeader
              ? { height: SHEET_FADE_PX }
              : headerTint ? { ...lineHeaderTint(headerTint), borderBottomColor: lineHeaderDivider(headerTint) } : undefined}
          >
            {floatingHeader
              ? null
              : (
                  <>
                    <div className="flex justify-center mb-2">
                      <div className="w-10 h-1 rounded-full bg-slate-300" />
                    </div>
                    {header(handleClose)}
                  </>
                )}
          </div>
          <div
            ref={bodyRef}
            onScroll={pageMode ? handlePageScroll : undefined}
            className="flex-1 overflow-y-auto overscroll-contain"
            style={{
            // Otherwise native scrolling double-counts our manual scroll.
              touchAction: 'none',
              // Rises over the drag strip as the sheet fills; reaches as far past
              // the foot so at full it still ends at the screen's bottom edge.
              ...(floatingHeader ? { translate: `0 calc(var(--sheet-progress, 0) * -${SHEET_FADE_PX}px)`, marginBottom: -SHEET_FADE_PX } : {})
            }}
          >
            {pageMode
              ? (
                  <div
                    ref={pageShiftRef}
                    style={{
                      // Translated, not collapsed, so the rise never reflows: at peek the title sits above the body's top.
                      'translate': '0 calc((var(--sheet-progress, 0) - 1) * var(--page-title-h, 0px))',
                      '--station-sticky-top': `${PAGE_BAR_PX}px`
                    } as React.CSSProperties}
                  >
                    <div ref={pageTitleRef} data-sheet-page-title className="relative" inert={snap !== 'full'}>
                      {pageTitle}
                    </div>
                    {children(contentReady)}
                  </div>
                )
              : children(contentReady)}
          </div>
        </div>
      </div>
    </SheetSnapContext.Provider>
  )
}
