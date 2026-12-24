import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type TransitionEvent
} from 'react'
import { useLocation, useNavigate } from 'react-router'
import clsx from 'clsx'
import { measureBox, morphStyle } from 'utils/morph'
import {
  cardZoom,
  type CardZoom,
  FDTJ_MAP_H,
  FDTJ_MAP_W,
  FDTJ_PREVIEW_H,
  FDTJ_GRID,
  FDTJ_PREVIEW_W,
  type FdtjTier,
  type PreviewCamera,
  pickTier,
  visibleTiles
} from 'utils/map-morph-camera'
import { MAP_PREVIEW_URL, mapTileUrl } from '~/lib/map-assets'
import { MapRoundelFaces } from './map-dark-filter'
import { useMapCamera } from '~/hooks/map-camera'
import { useReducedMotion } from '~/hooks/reduced-motion'
import { MapSkeleton, prefetchMapSkeleton, type SkeletonDoc } from './map-skeleton'
import { cloneCardFace, ReturnPaperOverlay, ReturnShrinkOverlay } from './map-return'
import { useIsDesktop } from '~/hooks/is-desktop'

// Card → fullscreen morph for the map nav card. Unlike the sheets (which morph
// a dialog and never leave the page), tapping the map card runs a real route
// navigation — so this overlay lives in the layout that hosts both `/` and
// `/map` and plays *over* the navigation: it expands from the card showing the
// paper sheet, draws the network while the route chunk/manifest/renderer load
// underneath, and fades once the canvas has painted its first frame at the same
// camera the drawing used. The wait happens inside the gesture instead of on a
// spinner.
//
// The map route also enters here directly (startDirect), without a card to morph
// from. That is not just for consistency: `/map`'s own loading fallback only
// covers the manifest fetch, which is a 439-byte prewarmed request, and the real
// wait — renderer construction, points, preview upload, first draw — happens
// after it, on a route that renders a bare canvas. Routing both entries through
// this overlay is what gives that window anything at all.

const MORPH_MS = 250
const MORPH_FALLBACK_MS = MORPH_MS + 150
const FACE_DELAY_MS = 50
const FACE_MS = 100
const FADE_MS = 200
const FADE_FALLBACK_MS = FADE_MS + 150
// If the map never reports a painted frame (dead network, renderer failure),
// the overlay must still get out of the way — the route's own fallback/error
// UI is underneath it.
const READY_TIMEOUT_MS = 4000

// Skeleton draw. DRAW is the whole cascade: the last corridor starts at SPAN and
// takes STROKE to finish, so SPAN + STROKE is the budget.
const SKELETON_STROKE_MS = 620
const SKELETON_SPAN_MS = 280
const SKELETON_DRAW_MS = SKELETON_SPAN_MS + SKELETON_STROKE_MS
// How long the draw is allowed to run before a ready signal may cut it short.
// This is the one number that decides whether the animation feels like a drawing
// or a flash: on a warm service-worker cache the map reports ready ~50ms in, and
// compressing the whole network into the settle window from there reads as a pop.
// The cost is that a warm open is up to MIN_DRAW + SETTLE slower than it was.
const SKELETON_MIN_DRAW_MS = 260
const SKELETON_SETTLE_MS = 150
// Longer than FADE_MS on purpose — see .map-skeleton in app.css.
const SKELETON_FADE_MS = 260
// One station marker popping in. Short relative to the stroke: a marker is punctuation on
// a line that is already being drawn, not an entrance of its own.
const SKELETON_STATION_MS = 220
// Starting a 900ms draw long after the gesture is worse than not drawing at all,
// so past this the overlay just holds as it always did. Card entries only: a
// direct entry has no gesture to stay close to, and its alternative to a late
// draw is staring at blank paper until the canvas is ready — so direct draws
// whenever the geometry lands, however late.
const SKELETON_LOAD_BUDGET_MS = 500

// Desktop aside: home's panel lifts away, the route changes once it is gone, the
// map controls rise over paper, then the paper lifts off the tile backdrop.
const ASIDE_NAV_MS = 100
const ASIDE_PAPER_DELAY_MS = 360
const ASIDE_PAPER_FADE_MS = 200

type Phase = 'idle' | 'morphing' | 'drawing' | 'settling' | 'holding' | 'fading'

export interface MapMorphController {
  // Begin the morph from this element's rect. No-op while a morph is already
  // running or under prefers-reduced-motion (plain navigation is the reduced
  // experience; the map route's preview backdrop covers the wait).
  // True when the overlay owns the navigation (zoom path): the caller must
  // preventDefault, and the route changes once the card has grown.
  start(card: HTMLElement, to: string): boolean
  // Desktop: home steps aside instead of the card zooming. Same return contract as start.
  startAside(card: HTMLElement, to: string): boolean
  // Enter fullscreen with no card to morph from, for direct/deep-link arrivals
  // at /map. No-op if a card morph is already running, so the card path wins.
  startDirect(): void
  // Warm the skeleton chunk and evaluate the map route module ahead of a
  // likely navigation.
  prefetch(): void
  // Map route: first frame containing the map has been presented.
  notifyMapReady(): void
  // Map route: its controls mounted (aside mode times the paper lift from here).
  notifyChromeShown(): void
  // Map route: error state mounted — reveal it now.
  notifyMapFailed(): void
  // Map route: its live camera, read when it leaves for home to draw the way back.
  registerCamera(camera: { current: PreviewCamera }): void
  // Desktop close button: controls drop, paper settles, then `go` navigates.
  // False when it doesn't apply; the caller then runs `go` itself.
  exitToHome(go: () => void): boolean
}

const noopController: MapMorphController = {
  start: () => false,
  startAside: () => false,
  startDirect: () => {},
  prefetch: () => {},
  notifyMapReady: () => {},
  notifyChromeShown: () => {},
  notifyMapFailed: () => {},
  registerCamera: () => {},
  exitToHome: () => false
}

const MapMorphContext = createContext<MapMorphController>(noopController)

// Evaluates the map route module (and with it the renderer modules it statically
// imports) ahead of the navigation. The card's `prefetch="intent"` only fetches and
// compiles the chunk — evaluation still runs at navigation time, and it landed as a
// long main-thread task in the middle of the skeleton draw (measured via LoAF script
// attribution; in dev, where each module is transformed on demand, it is the single
// biggest freeze). A dynamic import here resolves to the same module React Router
// code-split, so nothing is bundled twice; the cycle with map.tsx importing this file
// is harmless because the import is dynamic.
let mapRouteWarmed = false
function prefetchMapRoute() {
  if (mapRouteWarmed) return
  mapRouteWarmed = true
  void import('~/routes/map').catch(() => {
    mapRouteWarmed = false
  })
}

export function useMapMorph(): MapMorphController {
  return useContext(MapMorphContext)
}

interface AsideCover {
  tiles: boolean
  paperUp: boolean
  fading: boolean
  skeleton: ReactNode
}

// Home arriving back from the map: 'hold' keeps its panel lifted until an overlay clears.
export type HomeReturn = 'hold' | 'release' | null

interface MapMorphState {
  // Home is playing its exit; the route has not changed yet.
  leaving: boolean
  cover: AsideCover | null
  // Desktop close: controls dropping, paper settling over the map.
  exiting: boolean
  homeReturn: HomeReturn
}

const MapMorphStateContext = createContext<MapMorphState>({ leaving: false, cover: null, exiting: false, homeReturn: null })

export function useMapMorphHomeReturn(): HomeReturn {
  return useContext(MapMorphStateContext).homeReturn
}

export function useMapMorphExiting(): boolean {
  return useContext(MapMorphStateContext).exiting
}

export function useMapMorphLeaving(): boolean {
  return useContext(MapMorphStateContext).leaving
}

// The map is being entered through the desktop aside (its cover is up).
export function useMapMorphAside(): boolean {
  return useContext(MapMorphStateContext).cover !== null
}

// The aside mode's cover. Rendered by the map route itself: its root is fixed, a
// stacking context of its own, so a layout-level layer can't slot under its controls.
// `withChrome`: the map's controls are mounted alongside (not the manifest-loading screen).
export function MapAsideCover({ withChrome = false }: { withChrome?: boolean }) {
  const { cover } = useContext(MapMorphStateContext)
  const { notifyChromeShown } = useContext(MapMorphContext)
  useEffect(() => {
    if (withChrome) notifyChromeShown()
  }, [withChrome, notifyChromeShown])
  const { exiting } = useContext(MapMorphStateContext)
  if (exiting) return <div aria-hidden className="map-paper-in absolute inset-0 z-map-cover pointer-events-none bg-map-paper" />
  if (!cover) return null
  return (
    <div
      aria-hidden
      className="absolute inset-0 z-map-cover pointer-events-none"
      style={{ opacity: cover.fading ? 0 : 1, transition: `opacity ${FADE_MS}ms ease-out` }}
    >
      {cover.tiles && <MapPreviewBackdrop blur={false} tiers={[pickTier(0.5 * dpr(), 1)]} />}
      <div
        className="absolute inset-0 bg-map-paper"
        style={{ opacity: cover.paperUp ? 1 : 0, transition: `opacity ${ASIDE_PAPER_FADE_MS}ms ease-out` }}
      />
      {cover.skeleton}
    </div>
  )
}

// The preview image positioned exactly where the map's first frame draws it:
// map.tsx's initial camera (utils/map-morph-camera.ts) applied to the natural-
// size image via a composited per-axis scale, matching how the renderer
// stretches the preview over the full viewBox. Only the map route's loading
// fallback uses this now — it is what covers the wait for reduced-motion and
// direct arrivals, where the morph overlay never runs. The overlay itself used
// to layer it under the skeleton, but the skeleton's opaque sheet occluded it
// for the whole draw and the real canvas is already painted before the fade,
// so it never earned its raster there.
// Real tiles over the preview, which is ~0.13 px per map unit and blurs anywhere near 1x.
// Each tier stacks on the one below so a tile still decoding shows the softer layer.
function MapTileLayers({ camera, tiers }: { camera: { tx: number, ty: number, scale: number, w: number, h: number }, tiers: FdtjTier[] }) {
  const tiles = visibleTiles(camera, camera.w, camera.h)
  const tw = FDTJ_MAP_W / FDTJ_GRID
  const th = FDTJ_MAP_H / FDTJ_GRID
  return (
    <div
      className="absolute top-0 left-0 origin-top-left"
      style={{ transform: `translate(${camera.tx}px, ${camera.ty}px) scale(${camera.scale})` }}
    >
      {tiers.map(tier => tiles.map(({ r, c }) => (
        <img
          key={`${tier}-${r}-${c}`}
          src={mapTileUrl(r, c, tier)}
          data-map-art
          alt=""
          draggable={false}
          decoding="async"
          className="absolute max-w-none select-none"
          // +1 unit overlap hides the hairline seam between scaled tiles.
          style={{ left: c * tw, top: r * th, width: tw + 1, height: th + 1 }}
        />
      )))}
      <MapRoundelFaces tiles={tiles} tier={tiers[tiers.length - 1]} />
    </div>
  )
}

export function MapPreviewBackdrop({ blur = true, tiers }: { blur?: boolean, tiers?: FdtjTier[] }) {
  const [wrapRef, camera] = useMapCamera()

  return (
    <div ref={wrapRef} className="absolute inset-0 overflow-hidden" aria-hidden>
      {camera && (
        <>
          <img
          // Stamped, though with the service worker installed this changes
          // nothing — cacheFirst intercepts on pathname and ignores the query.
          // That is exactly why the bare URL hid for so long: it only poisons
          // the paths where the worker is absent (dev, the first visit before
          // install finishes, iOS after the worker is evicted).
            src={MAP_PREVIEW_URL}
            data-map-art
            data-map-preview
            alt=""
            draggable={false}
            width={FDTJ_PREVIEW_W}
            height={FDTJ_PREVIEW_H}
            // max-w-none is load-bearing: preflight's `max-width: 100%` would
            // shrink the natural-size layout box the scale is computed against.
            decoding="sync"
            className={clsx('absolute top-0 left-0 origin-top-left max-w-none select-none', blur && 'blur-xs')}
            style={{
              transform: `translate(${camera.tx}px, ${camera.ty}px) `
                + `scale(${camera.scale * FDTJ_MAP_W / FDTJ_PREVIEW_W}, ${camera.scale * FDTJ_MAP_H / FDTJ_PREVIEW_H})`
            }}
          />
          {tiers && tiers.length > 0 && <MapTileLayers camera={camera} tiers={tiers} />}
        </>
      )}
    </div>
  )
}

function useViewportSize() {
  const [size, setSize] = useState<{ w: number, h: number } | null>(null)
  useEffect(() => {
    const measure = () => setSize({ w: window.innerWidth, h: window.innerHeight })
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])
  return size
}

// The map card's face: the overlay's first frame, so the morph is a zoom into it.
// Must stay the card's padding box (absolute inset-0 in the card) and match
// cardZoom, or frame 0 shifts.
export function MapCardThumbnail() {
  const wrapRef = useRef<HTMLDivElement>(null)
  const viewport = useViewportSize()
  const [box, setBox] = useState<{ w: number, h: number } | null>(null)

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const zoom = viewport && box ? cardZoom({ left: 0, top: 0, width: box.w, height: box.h }, viewport.w, viewport.h) : null

  return (
    <div ref={wrapRef} data-map-card-thumb className="absolute inset-0 overflow-hidden" aria-hidden>
      {zoom && viewport && (
        <div
          className="absolute top-0 left-0 origin-top-left"
          style={{
            width: viewport.w,
            height: viewport.h,
            transform: `translate(${zoom.tx}px, ${zoom.ty}px) scale(${zoom.scale})`
          }}
        >
          <MapPreviewBackdrop blur={false} tiers={[thumbTier(zoom)]} />
        </div>
      )}
    </div>
  )
}

// The camera draws at scale ~0.5 px/unit before the card shrink; tiers are per device pixel.
const dpr = () => (typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1)
const thumbTier = (zoom: CardZoom) => pickTier(0.5 * zoom.scale * dpr())
// 1x cap: a 2x tile decodes to ~16 MB and the canvas takes over within a second anyway.
const overlayTiers = (zoom: CardZoom): FdtjTier[] => [...new Set([thumbTier(zoom), pickTier(0.5 * dpr(), 1)])]

function insetClip(zoom: CardZoom, radius: number) {
  const { top, right, bottom, left } = zoom.inset
  return `inset(${top}px ${right}px ${bottom}px ${left}px round ${radius}px)`
}

export function MapMorphProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>('idle')
  // The overlay first paints in its start state (transformed onto the card)
  // and only then gets the class that carries it to fullscreen — state-driven
  // so later re-renders (phase changes) can't accidentally strip it.
  const [open, setOpen] = useState(false)
  // A direct entry has no card, so it has no squashed frames to mask.
  const [direct, setDirect] = useState(false)
  // Mirrors `direct` for the synchronous read in loadSkeleton, same as skeletonRef.
  const directRef = useRef(false)
  const [skeleton, setSkeleton] = useState<SkeletonDoc | null>(null)
  const [drew, setDrew] = useState(false)
  // Card path with the preview already decoded in the card: clip-path zoom, no skeleton.
  const [zoom, setZoom] = useState(false)
  const zoomRef = useRef(false)
  const zoomGeoRef = useRef<{ zoom: CardZoom, radius: number } | null>(null)
  const cardFaceRef = useRef<HTMLElement | null>(null)
  const [aside, setAside] = useState(false)
  const asideRef = useRef(false)
  const [asideTiles, setAsideTiles] = useState(false)
  const asideTilesRef = useRef(false)
  const [paperUp, setPaperUp] = useState(true)
  const paperDoneRef = useRef(false)
  const paperTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Map → home.
  const isDesktop = useIsDesktop()
  const cameraSrcRef = useRef<{ current: PreviewCamera } | null>(null)
  const fromHomeRef = useRef(false)
  const [exiting, setExiting] = useState(false)
  const exitingRef = useRef(false)
  const exitDoneRef = useRef(false)
  const [ret, setRet] = useState<{ kind: 'shrink' | 'paper', camera: PreviewCamera } | { kind: 'settle' } | null>(null)
  // Navigating at tap would swap home for the blank map route behind the growing clip.
  const pendingNavRef = useRef<string | null>(null)

  // Everything the transitionend/timeout handlers need synchronously lives in
  // refs; `phase` state exists only to drive rendering.
  const phaseRef = useRef<Phase>('idle')
  const readyRef = useRef(false)
  // Whether the navigation this morph plays over has committed (/map became
  // the location). Needed by the location guard: going *back* mid-morph lands
  // on the exact location the morph started from, so comparing keys alone
  // can't tell "still waiting for the push" from "user backed out".
  const navigatedRef = useRef(false)
  const cardBoxRef = useRef<ReturnType<typeof measureBox> | null>(null)
  const cardRadiusRef = useRef(0)
  const startLocationKeyRef = useRef<string | null>(null)
  const readyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const morphTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const fadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Mirrors the `skeleton` state for the synchronous reads in finishMorph.
  const skeletonRef = useRef<SkeletonDoc | null>(null)
  const startedAtRef = useRef(0)
  const drawStartedAtRef = useRef(0)

  const location = useLocation()
  const navigate = useNavigate()
  const locationKeyRef = useRef(location.key)
  locationKeyRef.current = location.key

  const reducedMotion = useReducedMotion()
  const reducedMotionRef = useRef(reducedMotion)
  reducedMotionRef.current = reducedMotion

  const changePhase = useCallback((next: Phase) => {
    phaseRef.current = next
    setPhase(next)
  }, [])

  const clearTimer = (ref: { current: ReturnType<typeof setTimeout> | null }) => {
    if (ref.current !== null) clearTimeout(ref.current)
    ref.current = null
  }

  const reset = useCallback(() => {
    clearTimer(readyTimerRef)
    clearTimer(morphTimerRef)
    clearTimer(fadeTimerRef)
    clearTimer(settleTimerRef)
    clearTimer(paperTimerRef)
    readyRef.current = false
    setAside(false)
    asideRef.current = false
    setAsideTiles(false)
    asideTilesRef.current = false
    setPaperUp(true)
    paperDoneRef.current = false
    setOpen(false)
    setZoom(false)
    zoomRef.current = false
    zoomGeoRef.current = null
    cardFaceRef.current = null
    pendingNavRef.current = null
    setDirect(false)
    directRef.current = false
    setDrew(false)
    changePhase('idle')
  }, [changePhase])

  const beginFade = useCallback(() => {
    if (phaseRef.current === 'idle' || phaseRef.current === 'fading') return
    clearTimer(readyTimerRef)
    clearTimer(morphTimerRef)
    clearTimer(settleTimerRef)
    clearTimer(paperTimerRef)
    changePhase('fading')
    fadeTimerRef.current = setTimeout(reset, FADE_FALLBACK_MS)
  }, [changePhase, reset])

  const beginDraw = useCallback(() => {
    drawStartedAtRef.current = performance.now()
    setDrew(true)
    changePhase('drawing')
  }, [changePhase])

  // Ready arrived mid-draw. Rather than cutting the linework off, hand the rest to
  // MapSkeleton's fast-forward so the cascade finishes at speed and the crossfade
  // starts from a complete map.
  const beginSettle = useCallback(() => {
    if (phaseRef.current !== 'drawing') return
    clearTimer(settleTimerRef)

    const elapsed = performance.now() - drawStartedAtRef.current
    // Already finished on its own, which is the usual case on a slow load — there is
    // nothing left to compress, so don't spend the settle window on dead time.
    if (elapsed >= SKELETON_DRAW_MS) {
      beginFade()
      return
    }
    if (elapsed < SKELETON_MIN_DRAW_MS) {
      settleTimerRef.current = setTimeout(beginSettle, SKELETON_MIN_DRAW_MS - elapsed)
      return
    }

    changePhase('settling')
    settleTimerRef.current = setTimeout(beginFade, SKELETON_SETTLE_MS)
  }, [beginFade, changePhase])

  const finishMorph = useCallback(() => {
    if (phaseRef.current !== 'morphing') return
    clearTimer(morphTimerRef)
    const pendingNav = pendingNavRef.current
    pendingNavRef.current = null
    if (pendingNav) void navigate(pendingNav)
    // A map that was already ready before the morph even landed must not then sit
    // through the draw.
    if (readyRef.current) beginFade()
    else if (zoomRef.current) changePhase('holding')
    else if (skeletonRef.current) beginDraw()
    else changePhase('holding')
  }, [beginDraw, beginFade, changePhase, navigate])

  // Resolves null on failure, and is a no-op after the first call.
  const loadSkeleton = useCallback(() => {
    void prefetchMapSkeleton().then((doc) => {
      if (!doc) return
      skeletonRef.current = doc
      setSkeleton(doc)
      // Landed just after the morph gave up on it. Still worth drawing while it is
      // inside the budget — the alternative is a hold that has barely begun. Direct
      // entries ignore the budget entirely (see SKELETON_LOAD_BUDGET_MS).
      const late = performance.now() - startedAtRef.current
      const withinBudget = directRef.current || late <= SKELETON_LOAD_BUDGET_MS
      const previewCovers = zoomRef.current || (asideRef.current && asideTilesRef.current)
      if (phaseRef.current === 'holding' && withinBudget && !previewCovers) beginDraw()
    })
  }, [beginDraw])

  const prefetch = useCallback(() => {
    loadSkeleton()
    prefetchMapRoute()
  }, [loadSkeleton])

  const begin = useCallback(() => {
    startedAtRef.current = performance.now()
    startLocationKeyRef.current = locationKeyRef.current
    readyRef.current = false
    navigatedRef.current = false
    loadSkeleton()
    readyTimerRef.current = setTimeout(beginFade, READY_TIMEOUT_MS)
  }, [beginFade, loadSkeleton])

  const start = useCallback((card: HTMLElement, to: string) => {
    if (phaseRef.current !== 'idle') return false
    if (reducedMotionRef.current) return false

    cardBoxRef.current = measureBox(card)
    // Read rather than hardcoded, same as the sheet morph: tracks the card's
    // actual rounding.
    cardRadiusRef.current = parseFloat(getComputedStyle(card).borderTopLeftRadius) || 0

    const thumbImg = card.querySelector<HTMLImageElement>('[data-map-card-thumb] img[data-map-preview]')
    const cardFace = thumbImg?.complete && thumbImg.naturalWidth > 0 ? cloneCardFace(card) : null
    const geo = cardFace ? cardZoom(cardFace.rect, window.innerWidth, window.innerHeight) : null
    if (cardFace && geo) {
      zoomGeoRef.current = { zoom: geo, radius: cardFace.radius }
      zoomRef.current = true
      setZoom(true)
      cardFaceRef.current = cardFace.face
      pendingNavRef.current = to
    }
    fromHomeRef.current = true

    begin()
    changePhase('morphing')
    // Covers a transform transitionend that never fires (degenerate morph,
    // hidden tab) — same belt as the boot splash.
    morphTimerRef.current = setTimeout(finishMorph, MORPH_FALLBACK_MS)
    return pendingNavRef.current !== null
  }, [begin, changePhase, finishMorph])

  const finishAside = useCallback(() => {
    if (phaseRef.current !== 'morphing') return
    clearTimer(morphTimerRef)
    const pendingNav = pendingNavRef.current
    pendingNavRef.current = null
    if (pendingNav) void navigate(pendingNav)
    if (asideTilesRef.current) changePhase('holding')
    else if (skeletonRef.current) beginDraw()
    else changePhase('holding')
  }, [beginDraw, beginFade, changePhase, navigate])

  const startAside = useCallback((card: HTMLElement, to: string) => {
    if (phaseRef.current !== 'idle') return false
    if (reducedMotionRef.current) return false

    const preview = card.querySelector<HTMLImageElement>('[data-map-card-thumb] img[data-map-preview]')
    const tiles = !!preview?.complete && preview.naturalWidth > 0
    asideRef.current = true
    setAside(true)
    asideTilesRef.current = tiles
    setAsideTiles(tiles)
    pendingNavRef.current = to
    fromHomeRef.current = true
    begin()
    changePhase('morphing')
    morphTimerRef.current = setTimeout(finishAside, ASIDE_NAV_MS)
    return true
  }, [begin, changePhase, finishAside])

  const startDirect = useCallback(() => {
    if (phaseRef.current !== 'idle') return
    if (reducedMotionRef.current) return

    directRef.current = true
    begin()
    setDirect(true)
    // Fullscreen from the first frame: there is no card geometry to FLIP from, so
    // setOverlayRef sits this one out (it only acts while 'morphing').
    setOpen(true)
    if (skeletonRef.current) beginDraw()
    else changePhase('holding')
  }, [begin, beginDraw, changePhase])

  const notifyMapReady = useCallback(() => {
    if (phaseRef.current === 'morphing') readyRef.current = true
    else if (phaseRef.current === 'drawing') beginSettle()
    else if (phaseRef.current === 'holding') {
      // The paper is still lifting off the tiles: let it finish, then hand off.
      if (asideRef.current && asideTilesRef.current && !paperDoneRef.current) readyRef.current = true
      else beginFade()
    }
  }, [beginFade, beginSettle])

  const notifyChromeShown = useCallback(() => {
    if (!asideRef.current || !asideTilesRef.current) return
    if (phaseRef.current !== 'holding' || paperTimerRef.current !== null || paperDoneRef.current) return
    paperTimerRef.current = setTimeout(() => {
      setPaperUp(false)
      paperTimerRef.current = setTimeout(() => {
        paperTimerRef.current = null
        paperDoneRef.current = true
        if (readyRef.current) beginFade()
      }, ASIDE_PAPER_FADE_MS)
    }, ASIDE_PAPER_DELAY_MS)
  }, [beginFade])

  const notifyMapFailed = useCallback(() => {
    if (phaseRef.current !== 'idle') beginFade()
  }, [beginFade])

  const registerCamera = useCallback((camera: { current: PreviewCamera }) => {
    cameraSrcRef.current = camera
  }, [])

  // Controls are fully faded by ~165ms (90ms opacity, last one 75ms late) and the paper is in
  // by 150ms; the rest of their drop happens invisibly.
  const EXIT_NAV_MS = 160
  const exitToHome = useCallback((go: () => void) => {
    if (!isDesktop || reducedMotionRef.current || !fromHomeRef.current) return false
    if (phaseRef.current !== 'idle' || exitingRef.current) return false
    exitingRef.current = true
    setExiting(true)
    setTimeout(() => {
      exitDoneRef.current = true
      go()
    }, EXIT_NAV_MS)
    return true
  }, [isDesktop])

  const controller = useMemo<MapMorphController>(
    () => ({ start, startAside, startDirect, prefetch, notifyMapReady, notifyChromeShown, notifyMapFailed, registerCamera, exitToHome }),
    [start, startAside, startDirect, prefetch, notifyMapReady, notifyChromeShown, notifyMapFailed, registerCamera, exitToHome]
  )

  // Map → home, derived during render so the overlay commits with home: no frame of home without it.
  const [prevPath, setPrevPath] = useState(location.pathname)
  if (location.pathname !== prevPath) {
    setPrevPath(location.pathname)
    if (prevPath === '/map' && location.pathname === '/') {
      const camera = cameraSrcRef.current?.current
      if (exitDoneRef.current) setRet({ kind: 'settle' })
      else if (camera && !reducedMotion && phase === 'idle') setRet({ kind: isDesktop ? 'paper' : 'shrink', camera: { ...camera } })
    }
  }

  // Leaving /map for anywhere: the visit's return bookkeeping ends.
  useEffect(() => {
    if (location.pathname === '/map') return
    exitingRef.current = false
    setExiting(false)
    exitDoneRef.current = false
    fromHomeRef.current = false
    cameraSrcRef.current = null
  }, [location.pathname])

  // 'settle' needs no overlay: home read it at mount.
  useEffect(() => {
    if (ret?.kind !== 'settle') return
    const timer = setTimeout(() => setRet(null), 50)
    return () => clearTimeout(timer)
  }, [ret])

  const endReturn = useCallback(() => setRet(null), [])

  // Back/popstate mid-morph, or any navigation that doesn't land on /map:
  // the overlay must not sit over a page it doesn't belong to. The start
  // location itself is only exempt *before* the /map push commits — once it
  // has, arriving anywhere that isn't /map (including back at the start
  // location) dismisses the overlay.
  useEffect(() => {
    if (phaseRef.current === 'idle') return
    if (location.pathname === '/map') {
      navigatedRef.current = true
      return
    }
    if (navigatedRef.current || location.key !== startLocationKeyRef.current) beginFade()
  }, [location, beginFade])

  useEffect(() => reset, [reset])

  // Aside lets the controls enter as soon as the route changes: they rise over the paper.
  const holdChrome = phase !== 'idle' && phase !== 'fading' && !direct && !aside
  useEffect(() => {
    if (!holdChrome) return
    document.documentElement.setAttribute('data-map-morph-holding', '')
    return () => document.documentElement.removeAttribute('data-map-morph-holding')
  }, [holdChrome])

  // Ref callback rather than an effect: it runs during commit, so the start
  // transform is in place before the overlay's first paint (the same portal-
  // timing reasoning as SheetButton's setPanelRef). The release happens a
  // double rAF later, NOT synchronously: a newly inserted element has no
  // before-change style, so a set-reflow-unset in the insertion tick never
  // starts a transition — the start state must survive into a painted frame
  // before it is released (standard FLIP timing). The card face covers those
  // one or two squashed frames.
  const setOverlayRef = useCallback((node: HTMLDivElement | null) => {
    if (!node || phaseRef.current !== 'morphing') return

    const geo = zoomGeoRef.current
    if (zoomRef.current && geo) {
      const content = node.querySelector<HTMLElement>('[data-map-morph-content]')
      const faceSlot = node.querySelector<HTMLElement>('[data-map-morph-face-slot]')
      if (faceSlot && cardFaceRef.current && !faceSlot.firstChild) faceSlot.appendChild(cardFaceRef.current)
      // Children's layout effects measure before this ref runs, so the open state is
      // already computed: without transition:none the start state would animate in.
      node.style.transition = 'none'
      if (content) content.style.transition = 'none'
      node.style.clipPath = insetClip(geo.zoom, geo.radius)
      if (content) content.style.transform = `translate(${geo.zoom.tx}px, ${geo.zoom.ty}px) scale(${geo.zoom.scale})`
      void node.offsetWidth
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (phaseRef.current !== 'morphing' || !node.isConnected) return
          node.style.removeProperty('transition')
          content?.style.removeProperty('transition')
          node.style.removeProperty('clip-path')
          content?.style.removeProperty('transform')
          setOpen(true)
        })
      })
      return
    }

    const cardBox = cardBoxRef.current
    const morph = cardBox ? morphStyle(cardBox, measureBox(node), cardRadiusRef.current) : null
    if (!morph) {
      // No usable geometry (zero-area box): appear fullscreen and let the
      // fade-out do the work — a plain reveal, worse than the morph but intact.
      finishMorph()
      setOpen(true)
      return
    }

    node.style.transform = morph.transform
    node.style.borderRadius = morph.radius
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (phaseRef.current !== 'morphing' || !node.isConnected) return
        node.style.removeProperty('transform')
        node.style.removeProperty('border-radius')
        setOpen(true)
      })
    })
  }, [finishMorph])

  const handleTransitionEnd = (event: TransitionEvent<HTMLDivElement>) => {
    // Only the overlay's own box. Both the face mask and the skeleton layer fade
    // on opacity from inside here, and the skeleton's fade is deliberately the
    // longer of the two — without this guard its transitionend would reset the
    // whole overlay early and cut the real fade off.
    if (event.target !== event.currentTarget) return
    if (event.propertyName === 'transform' || event.propertyName === 'clip-path') finishMorph()
    else if (event.propertyName === 'opacity' && phaseRef.current === 'fading') reset()
  }

  // Gated on having actually started a draw, not merely on the geometry being loaded:
  // reaching the fade straight from 'morphing' or 'holding' must not flash a screenful
  // of undrawn linework on its way out.
  const skeletonMounted = skeleton !== null && drew && phase !== 'morphing' && phase !== 'holding'
  const skeletonNode = skeletonMounted && skeleton && phase !== 'idle'
    ? (
        <MapSkeleton
          doc={skeleton}
          phase={phase}
          strokeMs={SKELETON_STROKE_MS}
          spanMs={SKELETON_SPAN_MS}
          settleMs={SKELETON_SETTLE_MS}
          fadeMs={SKELETON_FADE_MS}
          stationMs={SKELETON_STATION_MS}
        />
      )
    : null

  // Until the fade, not the route change: home lingers a frame or two after navigate. Back mid-way fades.
  const leaving = aside && phase !== 'idle' && phase !== 'fading'
  const showCover = aside && phase !== 'idle' && phase !== 'morphing'
  const homeReturn: HomeReturn = ret ? (ret.kind === 'paper' ? 'hold' : 'release') : null
  const state = useMemo<MapMorphState>(() => ({
    leaving,
    cover: showCover ? { tiles: asideTiles, paperUp, fading: phase === 'fading', skeleton: skeletonNode } : null,
    exiting,
    homeReturn
  }), [leaving, showCover, asideTiles, paperUp, phase, skeletonNode, exiting, homeReturn])

  return (
    <MapMorphContext.Provider value={controller}>
      <MapMorphStateContext.Provider value={state}>
        {children}
        {ret?.kind === 'shrink' && <ReturnShrinkOverlay camera={ret.camera} onDone={endReturn} />}
        {ret?.kind === 'paper' && <ReturnPaperOverlay camera={ret.camera} onDone={endReturn} />}
        {phase !== 'idle' && !aside && (
          <div
            ref={setOverlayRef}
            onTransitionEnd={handleTransitionEnd}
            aria-hidden
            data-map-morph
            className={clsx(
            // z-map-morph sits below the boot splash on purpose: a direct
            // /map entry mounts this overlay while the splash is still up, and
            // the splash fades out over the drawing rather than being cut off.
              'fixed inset-0 z-map-morph overflow-hidden origin-top-left transform-gpu bg-map-paper pointer-events-none',
              zoom ? 'map-morph-zoom' : 'map-morph-overlay',
              open && 'map-morph-open',
              phase === 'fading' && 'map-morph-fading'
            )}
            style={{
              '--map-morph-ms': `${MORPH_MS}ms`,
              '--map-morph-fade-ms': `${FADE_MS}ms`,
              '--map-morph-face-ms': `${FACE_MS}ms`,
              '--map-morph-face-delay-ms': `${FACE_DELAY_MS}ms`
            } as CSSProperties}
          >
            {skeletonNode}
            {zoom && (
              <>
                <div data-map-morph-content className="map-morph-zoom-content absolute inset-0 origin-top-left">
                  {zoomGeoRef.current && <MapPreviewBackdrop blur={false} tiers={overlayTiers(zoomGeoRef.current.zoom)} />}
                </div>
                <div data-map-morph-face-slot className="map-morph-card-face" />
              </>
            )}
            {!direct && !zoom && <div className="map-morph-face" />}
          </div>
        )}
      </MapMorphStateContext.Provider>
    </MapMorphContext.Provider>
  )
}
