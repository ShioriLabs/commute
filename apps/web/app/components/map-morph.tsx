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
import { useMapCamera } from '~/hooks/map-camera'
import { useReducedMotion } from '~/hooks/reduced-motion'
import { MapSkeleton, prefetchMapSkeleton, type SkeletonDoc } from './map-skeleton'
import { cloneCardFace, ReturnPaperOverlay, ReturnShrinkOverlay } from './map-return'
import { useIsDesktop } from '~/hooks/is-desktop'

// Home's map card growing to fullscreen over the navigation, drawing the network until the map's
// first frame. /map uses it directly too.

const MORPH_MS = 250
const MORPH_FALLBACK_MS = MORPH_MS + 150
const FACE_DELAY_MS = 50
const FACE_MS = 100
const FADE_MS = 200
const FADE_FALLBACK_MS = FADE_MS + 150
/** Leave anyway, in case the map never reports. */
const READY_TIMEOUT_MS = 4000

/** SPAN + STROKE is the whole draw. */
const SKELETON_STROKE_MS = 620
const SKELETON_SPAN_MS = 280
const SKELETON_DRAW_MS = SKELETON_SPAN_MS + SKELETON_STROKE_MS
/** The shortest draw. Less reads as a flash; more slows a warm open. */
const SKELETON_MIN_DRAW_MS = 260
const SKELETON_SETTLE_MS = 150
/** Longer than FADE_MS on purpose. See .map-skeleton in app.css. */
const SKELETON_FADE_MS = 260
/** One marker popping in. */
const SKELETON_STATION_MS = 220
/** Past this, don't start drawing. Cards only; a direct entry draws whenever it can. */
const SKELETON_LOAD_BUDGET_MS = 500

/** Desktop: home lifts away, the route changes, controls rise, then the paper lifts. */
const ASIDE_NAV_MS = 100
const ASIDE_PAPER_DELAY_MS = 360
const ASIDE_PAPER_FADE_MS = 200

type Phase = 'idle' | 'morphing' | 'drawing' | 'settling' | 'holding' | 'fading'

export interface MapMorphController {
  /**
   * Grow from this card. True when it handles the navigation, so preventDefault. False while
   * running or with reduced motion.
   */
  start(card: HTMLElement, to: string): boolean
  /** Desktop: home steps aside. Returns as `start` does. */
  startAside(card: HTMLElement, to: string): boolean
  /** Fullscreen without a card, for direct entries. Never overrides a card. */
  startDirect(): void
  /** Warm the skeleton and the map route. */
  prefetch(): void
  /** The map's first frame is up. */
  notifyMapReady(): void
  /** The map's controls are mounted. */
  notifyChromeShown(): void
  /** The map failed; show its error now. */
  notifyMapFailed(): void
  /** The map's camera, read when it leaves for home. */
  registerCamera(camera: { current: PreviewCamera }): void
  /** Desktop close: play the exit, then `go`. False when it doesn't apply. */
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

/** Evaluate the map route early, or it freezes the draw. `prefetch` only downloads it. */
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

/** 'hold' keeps home's panel lifted until the overlay is gone. */
export type HomeReturn = 'hold' | 'release' | null

interface MapMorphState {
  /** Home is leaving; the route hasn't changed yet. */
  leaving: boolean
  cover: AsideCover | null
  /** Desktop close is playing. */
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

/** The map is opening beside home. */
export function useMapMorphAside(): boolean {
  return useContext(MapMorphStateContext).cover !== null
}

/** The paper cover. Rendered by the map, so it can sit under the controls. */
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

/** Tiles where the map's first frame draws them, softer tiers below. For the loading fallback only. */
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
          alt=""
          draggable={false}
          decoding="async"
          className="absolute max-w-none select-none"
          // 1 unit of overlap hides the seams.
          style={{ left: c * tw, top: r * th, width: tw + 1, height: th + 1 }}
        />
      )))}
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
          // Versioned for when there is no service worker.
            src={MAP_PREVIEW_URL}
            data-map-preview
            alt=""
            draggable={false}
            width={FDTJ_PREVIEW_W}
            height={FDTJ_PREVIEW_H}
            // Keep max-w-none, or preflight shrinks the box.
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

/** The card's face, and the overlay's first frame. Must match cardZoom. */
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

/** Tiers are per device pixel. */
const dpr = () => (typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1)
const thumbTier = (zoom: CardZoom) => pickTier(0.5 * zoom.scale * dpr())
/** 1x is enough for a second; 2x takes 16 MB. */
const overlayTiers = (zoom: CardZoom): FdtjTier[] => [...new Set([thumbTier(zoom), pickTier(0.5 * dpr(), 1)])]

function insetClip(zoom: CardZoom, radius: number) {
  const { top, right, bottom, left } = zoom.inset
  return `inset(${top}px ${right}px ${bottom}px ${left}px round ${radius}px)`
}

export function MapMorphProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>('idle')
  // Set by state after the first paint, so re-renders can't remove it.
  const [open, setOpen] = useState(false)
  // No card, so nothing to mask.
  const [direct, setDirect] = useState(false)
  // For reading right away.
  const directRef = useRef(false)
  const [skeleton, setSkeleton] = useState<SkeletonDoc | null>(null)
  const [drew, setDrew] = useState(false)
  // The card's preview is decoded, so zoom without the skeleton.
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
  // Map to home.
  const isDesktop = useIsDesktop()
  const cameraSrcRef = useRef<{ current: PreviewCamera } | null>(null)
  const fromHomeRef = useRef(false)
  const [exiting, setExiting] = useState(false)
  const exitingRef = useRef(false)
  const exitDoneRef = useRef(false)
  const [ret, setRet] = useState<{ kind: 'shrink' | 'paper', camera: PreviewCamera } | { kind: 'settle' } | null>(null)
  // Navigating on tap would show a blank map.
  const pendingNavRef = useRef<string | null>(null)

  // Handlers read refs; the state only drives rendering.
  const phaseRef = useRef<Phase>('idle')
  const readyRef = useRef(false)
  // Whether /map is open yet. Going back lands on the start, so keys alone can't tell.
  const navigatedRef = useRef(false)
  const cardBoxRef = useRef<ReturnType<typeof measureBox> | null>(null)
  const cardRadiusRef = useRef(0)
  const startLocationKeyRef = useRef<string | null>(null)
  const readyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const morphTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const fadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // For reading right away.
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

  /** Ready mid-draw: speed up the rest instead of cutting it. */
  const beginSettle = useCallback(() => {
    if (phaseRef.current !== 'drawing') return
    clearTimer(settleTimerRef)

    const elapsed = performance.now() - drawStartedAtRef.current
    // Already drawn, so nothing to speed up.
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
    // Ready before the morph landed, so skip the draw.
    if (readyRef.current) beginFade()
    else if (zoomRef.current) changePhase('holding')
    else if (skeletonRef.current) beginDraw()
    else changePhase('holding')
  }, [beginDraw, beginFade, changePhase, navigate])

  /** Null on failure. Runs once. */
  const loadSkeleton = useCallback(() => {
    void prefetchMapSkeleton().then((doc) => {
      if (!doc) return
      skeletonRef.current = doc
      setSkeleton(doc)
      // Late, but still worth drawing inside the budget.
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
    // Read from the card.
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
    // In case transitionend never fires.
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
    // Fullscreen from the start.
    setOpen(true)
    if (skeletonRef.current) beginDraw()
    else changePhase('holding')
  }, [begin, beginDraw, changePhase])

  const notifyMapReady = useCallback(() => {
    if (phaseRef.current === 'morphing') readyRef.current = true
    else if (phaseRef.current === 'drawing') beginSettle()
    else if (phaseRef.current === 'holding') {
      // Let the paper finish lifting.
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

  // The controls are gone by 165ms, the paper is in by 150ms.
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

  // Set during render, or home shows a frame without the overlay.
  const [prevPath, setPrevPath] = useState(location.pathname)
  if (location.pathname !== prevPath) {
    setPrevPath(location.pathname)
    if (prevPath === '/map' && location.pathname === '/') {
      const camera = cameraSrcRef.current?.current
      if (exitDoneRef.current) setRet({ kind: 'settle' })
      else if (camera && !reducedMotion && phase === 'idle') setRet({ kind: isDesktop ? 'paper' : 'shrink', camera: { ...camera } })
    }
  }

  // Left the map.
  useEffect(() => {
    if (location.pathname === '/map') return
    exitingRef.current = false
    setExiting(false)
    exitDoneRef.current = false
    fromHomeRef.current = false
    cameraSrcRef.current = null
  }, [location.pathname])

  // Home read 'settle' on mount.
  useEffect(() => {
    if (ret?.kind !== 'settle') return
    const timer = setTimeout(() => setRet(null), 50)
    return () => clearTimeout(timer)
  }, [ret])

  const endReturn = useCallback(() => setRet(null), [])

  // Drop the overlay on any page but /map. The start counts only until /map opens.
  useEffect(() => {
    if (phaseRef.current === 'idle') return
    if (location.pathname === '/map') {
      navigatedRef.current = true
      return
    }
    if (navigatedRef.current || location.key !== startLocationKeyRef.current) beginFade()
  }, [location, beginFade])

  useEffect(() => reset, [reset])

  // Controls rise over the paper as soon as the route changes.
  const holdChrome = phase !== 'idle' && phase !== 'fading' && !direct && !aside
  useEffect(() => {
    if (!holdChrome) return
    document.documentElement.setAttribute('data-map-morph-holding', '')
    return () => document.documentElement.removeAttribute('data-map-morph-holding')
  }, [holdChrome])

  /** Apply the start before paint, release it two frames later, or no transition runs. */
  const setOverlayRef = useCallback((node: HTMLDivElement | null) => {
    if (!node || phaseRef.current !== 'morphing') return

    const geo = zoomGeoRef.current
    if (zoomRef.current && geo) {
      const content = node.querySelector<HTMLElement>('[data-map-morph-content]')
      const faceSlot = node.querySelector<HTMLElement>('[data-map-morph-face-slot]')
      if (faceSlot && cardFaceRef.current && !faceSlot.firstChild) faceSlot.appendChild(cardFaceRef.current)
      // Without this, the start state would animate in.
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
      // No size to grow from, so just reveal.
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
    // Ignore transitions from inside; the skeleton's fade would end it early.
    if (event.target !== event.currentTarget) return
    if (event.propertyName === 'transform' || event.propertyName === 'clip-path') finishMorph()
    else if (event.propertyName === 'opacity' && phaseRef.current === 'fading') reset()
  }

  // Only once drawing began, or undrawn lines flash.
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

  // Until the fade; home stays a frame or two longer.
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
            // Below the boot splash, which fades over it.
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
