import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Link, useNavigate, useNavigationType, useSearchParams } from 'react-router'
import { XIcon, InfoIcon, CornersInIcon, NavigationArrowIcon } from '@phosphor-icons/react'
import useSWR from 'swr'
import LineRoundel from '~/components/line-roundel'
import LineSheet from '~/components/line-sheet'
import { findLine, lineCutShapes, linesNear, seedFadeFrom, type LinesManifest } from '~/lib/map-line-isolate'
import { prepareLinePaths } from '~/lib/map-line-path'
import { openSurface, isSurfaceOpen, type OpenSurface } from '~/lib/map-detail-surface'
import { easeCameraFlight } from '~/lib/map-easing'
import { clamp01, easeOut } from '~/lib/map-phase-tick'
import { pressRadius, stepImpulses, surfaceFrame, type ImpulseState } from '~/lib/map-surface-impulse'
import clsx from 'clsx'
import type { StandardResponse } from '@schema/response'
import type { Hub, Station } from '@commute/schemas'
import { fetcher } from 'utils/fetcher'
import { useLines } from '~/hooks/use-lines'
import { useSearchables } from '~/hooks/use-searchables'
import { hexToRgb01 } from 'utils/colors'
import { haptic } from 'utils/haptics'
import { staggerDelay, type StaggerOptions } from 'utils/stagger'
import { IS_LITE } from '~/lib/build-mode'
import { HOME_EXIT } from '~/lib/exit-links'
import { OPEN_PLACE_EVENT, type Place } from '~/lib/open-place'
import {
  createRenderer,
  DESKTOP_TILE_BUDGET_CEILING_BYTES,
  hitTest,
  labelAnchorPoint,
  markerLabelPoint,
  PHONE_TILE_BUDGET_CEILING_BYTES,
  pickTier,
  pointCornerRadius,
  pointStationId,
  renderDpr,
  ROUTE_DESATURATE_MAX,
  ROUTE_FADE_MAX,
  ROUTE_SCRIM_MAX_ALPHA,
  SELECTION_FADE_MAX,
  type Manifest,
  type Point,
  type PointsManifest,
  type Renderer,
  type RouteOverlayFrame,
  type RouteSegment,
  type CutShape,
  type LineIsolateOverlay,
  type SelectionOverlay,
  type Tier,
  type Transform
} from '../lib/map-renderer'
import { buildRouteOverlayModel, type RouteOverlayModel } from '../lib/map-route-overlay'
import { isBrtCorridor, type CorridorsManifest } from '../lib/map-corridors'
import { surfaceInset } from '../lib/map-surface-inset'
import { MAX_SCALE, clampTransform, minScaleFor } from '../lib/map-clamp-transform'
import { useReducedMotion } from '~/hooks/reduced-motion'
import MapFareChip, { MapFareChipGhost, type ChipRects } from '../components/map-fare-chip'
import MapRailPill from '../components/map-rail-pill'
import Wordmark from '../components/wordmark'
import MapFareSheet from '../components/map-fare-sheet'
import { useFareQuery } from '../components/fare-sheet/use-fare-query'
import { drawnLegsOf } from '~/components/fare-sheet/steps'
import {
  createRecoveryController,
  MAX_RECOVERY_ATTEMPTS,
  type RecoveryController,
  type RecoveryState
} from '../lib/map-context-recovery'
import { getUnservedStation } from '../lib/unserved-stations'
import { AuthorOverlay, handleAuthorTap } from '../components/map-author'
import {
  MapGlDebugPanel,
  useMapGlDebugApi,
  type MapGlDebugApi
} from '../components/map-gl-debug'
import { isMapGlDebugEnabled } from '../hooks/secret-features'
import StationSheet from '../components/station-sheet'
import HubSheet from '../components/hub-sheet'
import PaneStackProvider from '../components/pane-stack'
import type { PaneDescriptor } from '../components/pane-stack/model'
import { MapAsideCover, MapPreviewBackdrop, useMapMorph, useMapMorphAside, useMapMorphExiting } from '../components/map-morph'
import { prefetchMapSkeleton } from '../components/map-skeleton'
import { DOCK_CENTRE_PX, PEEK_FRACTION, type DockTarget, type ExternalDrag } from '../components/bottom-sheet'
import { RAIL_PILL_RESERVED_PX, RailYieldedContext, SIDE_PANE_OCCUPIED_PX } from '../components/side-pane'
import { useIsDesktop } from '~/hooks/is-desktop'
// Imported as a URL, so its name is hashed. Never move it to public/. See docs/fdtj-map-points.md.
import pointsUrl from '../data/points.json?url'
import labelPointsUrl from '../data/label-points.json?url'
// The same, from the same script.
import corridorsUrl from '../data/map-corridors.json?url'
import linesUrl from '../data/map-lines.json?url'
import { MAP_PAGE_DESCRIPTION, MAP_PAGE_TITLE } from '~/lib/page-titles'
import { sortLineKeysForDisplay } from '~/utils/lines'
import { surfaceOf, type MorphOrigin } from '~/lib/box-morph'

// Load the skeleton as early as possible, before the overlay needs it.
void prefetchMapSkeleton()

const TAP_MOVEMENT_THRESHOLD_CSS_PX = 8
const TOUCH_HIT_SLOP_CSS_PX = 12
const AUTHOR_LS_KEY = 'fdtj-author-points-v1'

/** In ms; lower is snappier. For wheel zoom and the end of a gesture. */
const LERP_TAU_MS = 80
/** How fast a fling slows down. */
const INERTIA_TAU_MS = 180
/** Stop a fling below this speed, in px/ms. */
const INERTIA_MIN_VELOCITY = 0.04
/** Pointer samples used for the release speed. */
const VELOCITY_SAMPLE_WINDOW_MS = 80

/** The spotlight's fade. */
const SPOTLIGHT_IN_MS = 350
const SPOTLIGHT_OUT_MS = 220
/** The halo before the line's colour loads (slate-500). */
const SPOTLIGHT_NEUTRAL_COLOR: [number, number, number] = [0.39, 0.45, 0.55]
/** Two taps within this time and distance are a double tap. */
const DOUBLE_TAP_MS = 300
const DOUBLE_TAP_RADIUS_CSS_PX = 30

/** Free the tiles after this long in the background. */
const HIDDEN_RELEASE_DELAY_MS = 3000

/** The route's fade. */
const ROUTE_FADE_MS = 250
/** Room for the chip when fitting a route. */
const CHIP_CLEARANCE_PX = 228
/** The header's height until measured. */
const FLOATING_HEADER_FALLBACK_PX = 104
/** How far the docked pills reach above the sheet. Fixed, since it is needed before the sheet renders. */
const DOCK_RESERVE_PX = 8
const DOCK_PILL_PX = 48
/** How far below its dock the route pill rests. It moves once the sheet reaches it. */
const PILL_RIDE_OFFSET_PX = 16 + 22 + 16
/** Around a fitted route. */
const FIT_BOUNDS_PAD_CSS_PX = 48

export function meta() {
  const title = MAP_PAGE_TITLE
  const description = MAP_PAGE_DESCRIPTION
  const image = 'https://commute.shiorilabs.id/img/og-map.png'
  return [
    { title },
    { name: 'description', content: description },
    { property: 'og:title', content: title },
    { property: 'og:description', content: description },
    { property: 'og:image', content: image },
    { name: 'twitter:title', content: title },
    { name: 'twitter:description', content: description },
    { name: 'twitter:image', content: image }
  ]
}

const WHEEL_ZOOM_INTENSITY = 0.0015

// Must match SidePane's DURATION.
/** Slower than an entrance, or a pan looks like a jump. Tuned with easeCameraFlight. */
const FLY_POINT_MS = 450
const FLY_ZOOM_STEP_MS = 350
/** Zoom in to at least this for a search result. Never out. */
const SEARCH_FOCUS_SCALE = 0.8

const SIDE_PANE_SETTLE_MS = 250
/** About when BottomSheet settles (3 × TAU). Never tie it to the pane's. */
const SHEET_SETTLE_MS = 240

/** 44px is the smallest tap target. */
const MAP_BUTTON_CLASS
  = 'rounded-full bg-ground/90 backdrop-blur shadow-lg w-11 h-11 flex items-center justify-center cursor-pointer'

/** The same in the bottom-right group. Corners come from `[data-connected]` in app.css. */
const MAP_GROUP_BUTTON_CLASS
  = 'bg-ground/90 backdrop-blur shadow-lg w-11 h-11 flex items-center justify-center cursor-pointer'

/** The title, then the buttons, fare first. */
const MAP_CHROME_STAGGER: StaggerOptions = { step: 60, maxIndex: 4, offset: 60 }
/** Desktop: matches PanelSwap, which just played its exit. */
const ASIDE_CHROME_STAGGER: StaggerOptions = { step: 25, maxIndex: 4 }

/**
 * The way out when the map fails. Never an ExitLink; in lite that reloads this page. The text
 * changes with it.
 */
function MapHomeEscape() {
  const className = 'mt-3 px-4 py-2 text-sm text-slate-600'

  if (HOME_EXIT.kind === 'external') {
    return (
      <a href={HOME_EXIT.href} className={className}>
        Buka Commute
      </a>
    )
  }

  return (
    <Link to={HOME_EXIT.to} className={className}>
      Kembali ke Beranda
    </Link>
  )
}

/**
 * The best tier this device can hold. Tier 2 is 10.7 MB per tile, tier 4 is 85 MB and desktop only.
 * 2D is capped hardest.
 */
function pickMaxTier(rendererKind: Renderer['kind'], viewportW: number): Tier {
  if (rendererKind === 'canvas2d') return 1
  const isSmallViewport = viewportW < 768
  const isLowCoreDevice = (navigator.hardwareConcurrency ?? 8) <= 4
  if (isSmallViewport || isLowCoreDevice) return 2
  return 4
}

/** Frame times for the debug panel, about 4 seconds. A ring buffer, to avoid allocations. */
const FRAME_SAMPLE_COUNT = 240
const frameSamples = new Float32Array(FRAME_SAMPLE_COUNT)
let frameSampleCursor = 0
let frameSamplesFilled = 0

function recordFrameInterval(ms: number) {
  frameSamples[frameSampleCursor] = ms
  frameSampleCursor = (frameSampleCursor + 1) % FRAME_SAMPLE_COUNT
  if (frameSamplesFilled < FRAME_SAMPLE_COUNT) frameSamplesFilled++
}

function frameP95(): number {
  if (frameSamplesFilled === 0) return 0
  /** Copy before sorting, or the ring is scrambled. */
  const sorted = Array.from(frameSamples.subarray(0, frameSamplesFilled)).sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]
}

/** Draw plain segments as a route, for the debug modes. */
function debugSegmentsToModel(segments: RouteSegment[]): RouteOverlayModel {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const segment of segments) {
    minX = Math.min(minX, segment.ax, segment.bx)
    maxX = Math.max(maxX, segment.ax, segment.bx)
    minY = Math.min(minY, segment.ay, segment.by)
    maxY = Math.max(maxY, segment.ay, segment.by)
  }
  return {
    overlay: { segments, pins: [] },
    bbox: segments.length > 0 ? { minX, minY, maxX, maxY } : { minX: 0, minY: 0, maxX: 0, maxY: 0 }
  }
}

/**
 * The phone's OTW pill: plans a route, or acts for the open station once it has ridden up. See
 * handlePillFrame. Only its accessible name changes.
 */
function RoutePill({ otw, hidden, onClick }: { otw: boolean, hidden: boolean, onClick: () => void }) {
  // Hides like the dock's row, so it moves with the pin. Clips only the top.
  const EASE = 'var(--ease-ios-spring)'
  return (
    <div style={{ clipPath: 'inset(0 -24px -24px)' }}>
      <div
        className="motion-reduce:transition-none!"
        style={{
          translate: hidden ? '0 calc(-100% - 0.5rem)' : '0 0',
          opacity: hidden ? 0 : 1,
          transition: hidden
            ? `translate 300ms ${EASE}, opacity 150ms ${EASE} 90ms`
            : `translate 300ms ${EASE}, opacity 200ms ${EASE}`,
          pointerEvents: hidden ? 'none' : undefined
        }}
      >
        <button
          type="button"
          onClick={onClick}
          aria-label={otw ? 'OTW dari atau ke stasiun ini' : 'OTW, cek rute dan tarif'}
          tabIndex={hidden ? -1 : undefined}
          // h-11 is the tap target; the label sets the width.
          className="rounded-full bg-brand text-white shadow-lg h-11 pl-4 pr-5 flex items-center justify-center gap-2 cursor-pointer font-bold text-sm transition-[scale] duration-150 ease-out active:scale-[0.98]"
          // Set every frame, never transitioned. Takes taps only while shown.
          style={{ opacity: 'var(--pill-fade, 1)', pointerEvents: hidden ? 'none' : 'var(--pill-events, auto)' as React.CSSProperties['pointerEvents'] }}
        >
          <NavigationArrowIcon weight="bold" mirrored className="w-5 h-5" />
          OTW
        </button>
      </div>
    </div>
  )
}

export default function MapPage() {
  const { line: resolveLine } = useLines()
  const { data: manifest, error, mutate: mutateManifest } = useSWR<Manifest>(
    '/maps/fdtj/manifest.json',
    (url: string) => fetch(url).then(r => r.json())
  )

  // Covers the map until its first frame. Tell it about failures too.
  const morph = useMapMorph()
  // Read once; changing it would retime the animation.
  const [asideEntry] = useState(useMapMorphAside())
  const chromeEnter = (index: number): CSSProperties => {
    if (!asideEntry) return { 'animationDelay': staggerDelay(index, MAP_CHROME_STAGGER), '--map-chrome-i': index } as CSSProperties
    const delay = staggerDelay(index, ASIDE_CHROME_STAGGER)
    return {
      'animationDelay': `${delay}, calc(${delay} + 30ms)`,
      'animationDuration': '240ms, 150ms',
      'animationTimingFunction': 'var(--ease-ios-spring), linear',
      '--map-chrome-rise': '20px',
      '--map-chrome-i': index
    } as CSSProperties
  }
  const morphReadySignaledRef = useRef(false)
  const chromeExiting = useMapMorphExiting()
  useEffect(() => {
    if (error) morph.notifyMapFailed()
  }, [error, morph])
  // For entries without a card. Does nothing when a card is already morphing.
  useEffect(() => {
    morph.startDirect()
  }, [morph])
  const { data: pointsManifest } = useSWR<PointsManifest>(
    pointsUrl,
    (url: string) => fetch(url).then(r => r.json())
  )
  /**
   * Tap targets for station names, from scripts/build-label-points.ts. Never put them in
   * `workingPoints`, which author mode exports.
   */
  const { data: labelPointsManifest } = useSWR<PointsManifest>(
    labelPointsUrl,
    (url: string) => fetch(url).then(r => r.json())
  )
  /** The drawn corridors. Never wait for them; a route falls back to chords. */
  const { data: corridorsManifest } = useSWR<CorridorsManifest>(
    corridorsUrl,
    (url: string) => fetch(url).then(r => r.json())
  )
  /** Traced lines, for showing one alone. A line without an entry can't be isolated. */
  const { data: linesManifest } = useSWR<LinesManifest>(
    linesUrl,
    (url: string) => fetch(url).then(r => r.json())
  )
  // Hub tap targets: a `HUB-…` id to its slug.
  const { data: hubs } = useSWR<StandardResponse<Hub[]>>(
    new URL('/hubs', import.meta.env.VITE_API_BASE_URL).href,
    fetcher
  )
  const hubSlugById = useMemo(() => {
    const index = new Map<string, string>()
    for (const hub of hubs?.data ?? []) index.set(hub.id, hub.slug)
    return index
  }, [hubs, resolveLine])
  // Station to hub for "Arah" pairs, from the search index, since /hubs leaves them out.
  const { searchables } = useSearchables()
  const directionalHubByStation = useMemo(() => {
    const index = new Map<string, string>()
    for (const item of searchables) {
      const slug = item.data?.['hub-slug']
      const ids = item.data?.['station-ids']
      if (!slug || !ids) continue
      for (const id of ids.split(',')) index.set(id, slug)
    }
    return index
  }, [searchables])
  /** The halo's colour per hub, ready at tap time. */
  const hubColorById = useMemo(() => {
    const index = new Map<string, [number, number, number]>()
    for (const hub of hubs?.data ?? []) {
      // The dictionary has the colour.
      const color = resolveLine(hub.lines[0])?.colorCode
      if (color) index.set(hub.id, hexToRgb01(color))
    }
    return index
  }, [hubs, resolveLine])

  const [searchParams] = useSearchParams()
  const debugHitboxes = import.meta.env.DEV && searchParams.get('debug') === 'hitboxes'
  // `?debug`: draw every corridor in its own colour, to check it against the map.
  const debugCorridors = import.meta.env.DEV && searchParams.get('debug') === 'corridors'
  // `?debug=trace`: draw the traced lines on a blank map.
  const debugTrace = import.meta.env.DEV && searchParams.get('debug') === 'trace'
  const [surfaceVisible, setSurfaceVisible] = useState(!debugTrace)
  /** Lines hidden in trace mode. Empty shows all. */
  const [traceHiddenLines, setTraceHiddenLines] = useState<Set<string>>(() => new Set())
  /** TJ strokes hidden by colour, since a colour can't be tied to one line. */
  const [traceHiddenTjColors, setTraceHiddenTjColors] = useState<Set<string>>(() => new Set())
  const authorMode = import.meta.env.DEV && searchParams.get('author') === '1'

  /** The pair on the map. State owns it; the URL is only written, never read again. */
  const [routePair, setRoutePair] = useState<{ fromId: string | null, toId: string | null }>(() => {
    const parse = (v: string | null) => (v && v.includes('-') ? v : null)
    return { fromId: parse(searchParams.get('from')), toId: parse(searchParams.get('to')) }
  })

  /** Merge into the URL, so `?debug=` and `?author=` survive. */
  const syncRouteUrl = (fromId: string | null, toId: string | null) => {
    const params = new URLSearchParams(window.location.search)
    if (fromId) params.set('from', fromId)
    else params.delete('from')
    if (toId) params.set('to', toId)
    else params.delete('to')
    const qs = params.toString()
    history.replaceState(history.state, '', qs ? `${window.location.pathname}?${qs}` : window.location.pathname)
  }

  /** Picking the other end's station swaps them. */
  const setRouteEndpoint = (which: 'from' | 'to', stationId: string) => {
    let { fromId, toId } = routePair
    if (which === 'from') {
      if (stationId === toId) toId = fromId
      fromId = stationId
    } else {
      if (stationId === fromId) fromId = toId
      toId = stationId
    }
    setRoutePair({ fromId, toId })
    syncRouteUrl(fromId, toId)
  }

  const clearRoute = () => {
    setRoutePair({ fromId: null, toId: null })
    syncRouteUrl(null, null)
  }

  const navigate = useNavigate()
  const navigationType = useNavigationType()
  const handleBackButton = useCallback(() => {
    const go = () => {
      if (navigationType === 'POP') {
        // No history, so go home. See HOME_EXIT.
        if (HOME_EXIT.kind === 'internal') navigate(HOME_EXIT.to)
        else window.location.assign(HOME_EXIT.href)
      } else {
        history.back()
      }
    }
    if (!morph.exitToHome(go)) go()
  }, [navigationType, navigate, morph])

  // The points: points.json, or an editable copy in author mode.
  const [workingPoints, setWorkingPoints] = useState<Point[]>([])

  /** Markers and labels. Never add labels in author mode, which exports this. */
  const hitPoints = useMemo(
    () => (authorMode ? workingPoints : [...workingPoints, ...(labelPointsManifest?.points ?? [])]),
    [authorMode, workingPoints, labelPointsManifest]
  )
  // Without labels in author mode.
  const hitPointsRef = useRef<Point[]>([])
  hitPointsRef.current = hitPoints

  // The pill being edited.
  const [editingId, setEditingId] = useState<string | null>(null)
  // Render every frame in author mode, so its input follows the map.
  const [, setRenderTick] = useState(0)

  // Author mode starts from localStorage, else points.json.
  const authorHydratedRef = useRef(false)
  useEffect(() => {
    if (authorMode) {
      if (authorHydratedRef.current) return
      try {
        const raw = window.localStorage.getItem(AUTHOR_LS_KEY)
        if (raw) {
          setWorkingPoints(JSON.parse(raw) as Point[])
          authorHydratedRef.current = true
          return
        }
      } catch (e) {
        console.warn('[author] localStorage read failed', e)
      }
      if (pointsManifest) {
        setWorkingPoints(pointsManifest.points)
        authorHydratedRef.current = true
      }
    } else {
      setWorkingPoints(pointsManifest?.points ?? [])
    }
  }, [authorMode, pointsManifest])

  useEffect(() => {
    if (!authorMode || !authorHydratedRef.current) return
    try {
      window.localStorage.setItem(AUTHOR_LS_KEY, JSON.stringify(workingPoints))
    } catch (e) {
      console.warn('[author] localStorage write failed', e)
    }
  }, [authorMode, workingPoints])

  // The open journey. Kept here, since the overlay and the chip need it with the sheet closed.
  const [selectedJourney, setSelectedJourney] = useState(0)

  // The only fare query here, for the overlay, chip and sheet. routePair owns the pair.
  const fareQuery = useFareQuery({
    controlledPair: routePair,
    // Mirror only the pair, not the criteria; those belong to /fare. Skip when unchanged, or the
    // overlay is rebuilt.
    onStateChange: (fromId, toId) => {
      setRoutePair(prev => (prev.fromId === fromId && prev.toId === toId ? prev : { fromId, toId }))
      syncRouteUrl(fromId, toId)
    },
    // meta() sets the title here.
    syncDocumentTitle: false
  })
  const fareResponse = fareQuery.fare

  /** What the map is about. */
  const journeys = useMemo(
    () => (fareResponse?.data ? fareResponse.data.journeys : []),
    [fareResponse]
  )
  const activeJourney = journeys[selectedJourney] ?? journeys[0] ?? null

  // Reset on a new answer; the index means nothing across answers.
  useEffect(() => setSelectedJourney(0), [fareResponse])

  // Names and lines for the rail card, from the fare query. Null while loading.
  const railEndpoints = {
    from: fareQuery.origin,
    to: fareQuery.destination
  }

  const fareError = fareQuery.error
  const fareLoading = fareQuery.isLoading

  /** Stations projected onto their lines. Memoised apart, since the overlay is rebuilt often. */
  const linePaths = useMemo(
    () => prepareLinePaths(linesManifest, workingPoints),
    [linesManifest, workingPoints]
  )

  /** The route to draw. Without a fare, just the pins. */
  const routeModel = useMemo<RouteOverlayModel | null>(() => {
    if (debugTrace) {
      /** Rail, from map-lines.json. Toggled by `key`. */
      const railSegments: RouteSegment[] = (linesManifest?.lines ?? [])
        .filter(line => !traceHiddenLines.has(line.key))
        .flatMap(line =>
          line.segments.flatMap(segment =>
            segment.edges.map(([ax, ay, bx, by]) => ({
              ax,
              ay,
              bx,
              by,
              r: line.r,
              // The drawn colour, not the brand's, or a good trace looks wrong.
              color: hexToRgb01(line.inkColor ?? line.color),
              kind: 'ride' as const
            }))
          )
        )
      /** TJ, toggled by colour. See traceHiddenTjColors. */
      const tjSegments: RouteSegment[] = (corridorsManifest?.corridors ?? [])
        .filter(corridor => isBrtCorridor(corridor) && !traceHiddenTjColors.has(corridor.c.toLowerCase()))
        .flatMap(corridor =>
          corridor.pts.slice(0, -1).map((from, i) => ({
            ax: from[0],
            ay: from[1],
            bx: corridor.pts[i + 1][0],
            by: corridor.pts[i + 1][1],
            r: corridor.w / 2,
            color: hexToRgb01(corridor.c),
            kind: 'ride' as const
          }))
        )
      return debugSegmentsToModel([...railSegments, ...tjSegments])
    }
    if (debugCorridors) {
      /** Drawn with the route overlay. */
      const segments: RouteSegment[] = (corridorsManifest?.corridors ?? []).flatMap(corridor =>
        corridor.pts.slice(0, -1).map((from, i) => ({
          ax: from[0],
          ay: from[1],
          bx: corridor.pts[i + 1][0],
          by: corridor.pts[i + 1][1],
          r: corridor.w / 2,
          color: hexToRgb01(corridor.c),
          kind: 'ride' as const
        }))
      )
      return debugSegmentsToModel(segments)
    }
    if (!routePair.fromId && !routePair.toId) return null
    if (workingPoints.length === 0) return null
    return buildRouteOverlayModel(
      activeJourney ? { legs: drawnLegsOf(activeJourney) } : null,
      routePair,
      workingPoints,
      resolveLine,
      corridorsManifest?.corridors ?? null,
      linePaths,
      corridorsManifest?.connectors ?? null
    )
  }, [debugCorridors, debugTrace, traceHiddenLines, traceHiddenTjColors, linesManifest, activeJourney, routePair, workingPoints, resolveLine, corridorsManifest, linePaths])

  /** TJ's stroke colours. See traceHiddenTjColors. */
  const traceTjColors = useMemo(() => {
    if (!debugTrace) return []
    const seen = new Set<string>()
    const ordered: string[] = []
    for (const corridor of corridorsManifest?.corridors ?? []) {
      if (!isBrtCorridor(corridor)) continue
      const hex = corridor.c.toLowerCase()
      if (seen.has(hex)) continue
      seen.add(hex)
      ordered.push(hex)
    }
    return ordered.sort()
  }, [debugTrace, corridorsManifest])

  /** Whether everything is hidden. Derived, since each chip changes it too. Empty groups count as hidden. */
  const traceAllHidden = useMemo(() => {
    const lines = linesManifest?.lines ?? []
    const linesHidden = lines.every(line => traceHiddenLines.has(line.key))
    const coloursHidden = traceTjColors.every(hex => traceHiddenTjColors.has(hex))
    return linesHidden && coloursHidden
  }, [linesManifest, traceTjColors, traceHiddenLines, traceHiddenTjColors])

  const viewportRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const rendererRef = useRef<Renderer | null>(null)
  const dirtyRef = useRef(true)
  const rafRef = useRef<number>(0)
  const currentTierRef = useRef<Tier>(1)
  /** Wakes the parked render loop. Any change outside the loop must call markDirty. */
  const wakeRef = useRef<() => void>(() => {})
  const markDirty = useCallback(() => {
    dirtyRef.current = true
    wakeRef.current()
  }, [])

  // Cached, since reading it on every pinch causes a reflow.
  const viewportRectRef = useRef<DOMRect | null>(null)
  const getViewportRect = () => {
    if (!viewportRectRef.current && viewportRef.current) {
      viewportRectRef.current = viewportRef.current.getBoundingClientRect()
    }
    return viewportRectRef.current
  }

  const [viewportSize, setViewportSize] = useState({ w: 0, h: 0 })
  // The surface is below the map on phones, beside it on desktop.
  const isDesktop = useIsDesktop()
  const prefersReducedMotion = useReducedMotion()

  // Hides during a gesture, returns on an empty tap.
  const [chromeVisible, setChromeVisible] = useState(true)
  const [attributionOpen, setAttributionOpen] = useState(false)
  // From `OPERATOR-CODE`, split at the first hyphen.
  const [selectedStation, setSelectedStation] = useState<{ operator: string, code: string } | null>(null)
  const [selectedHubSlug, setSelectedHubSlug] = useState<string | null>(null)
  // Set together with selectedHubSlug by openDetailSurface.
  const [selectedHubMember, setSelectedHubMember] = useState<string | null>(null)
  // The station the shown line was opened from, for its back button. Null when tapped on the map.
  const [isolateOrigin, setIsolateOrigin] = useState<{ operator: string, code: string } | null>(null)
  // The fare sheet and where it opens. `id` is its key, so reopening during a close mounts a new one.
  const [fareSheet, setFareSheet] = useState<{ snap: 'peek' | 'full', id: number } | null>(null)
  // The line whose sheet is open. Apart from isolateRef, which outlives it by a fade.
  const [openLineKey, setOpenLineKey] = useState<string | null>(null)
  // See clampInsetT.
  const [floatingHeaderPx, setFloatingHeaderPx] = useState(0)
  // The buttons and camera stay above it.
  const [chipPx, setChipPx] = useState(0)
  // Set when the sheet grew from the chip.
  const [chipRects, setChipRects] = useState<ChipRects | null>(null)
  const [chipInstant, setChipInstant] = useState(false)
  // Desktop: what the OTW card is growing from, hidden meanwhile.
  const [railMorph, setRailMorph] = useState<'bar' | 'chip' | null>(null)
  const railMorphElRef = useRef<HTMLElement | null>(null)
  const railOrigin = useMemo<MorphOrigin | undefined>(() => (railMorph
    ? {
        measure: () => {
          const el = railMorphElRef.current
          // Gone, so just slide.
          if (!el?.isConnected) return null
          const rect = el.getBoundingClientRect()
          return rect.width > 0 && rect.height > 0 ? { end: { rect, el }, surface: surfaceOf(el) } : null
        },
        // The chip opens downward.
        reveal: railMorph === 'chip' ? 'unroll' : 'fade'
      }
    : undefined), [railMorph])
  // Holds the drag until the sheet mounts.
  const externalDragRef = useRef<ExternalDrag | null>(null)
  const chipDragRef = useRef<{ startY: number, live: boolean, last: [number, number] | null } | null>(null)
  const [chipDragging, setChipDragging] = useState(false)
  const [chipGhosted, setChipGhosted] = useState(false)
  // The rising pills push the corner buttons out.
  const cornerRef = useRef<HTMLDivElement>(null)
  const [cornerKnocked, setCornerKnocked] = useState(false)
  const handleFareFrame = useCallback((heightPx: number, _progress: number, dockCentreY: number | null) => {
    const corner = cornerRef.current?.getBoundingClientRect()
    if (!corner) return
    const top = dockCentreY !== null ? dockCentreY - DOCK_PILL_PX / 2 : window.innerHeight - heightPx
    setCornerKnocked(top < corner.bottom)
  }, [])
  useEffect(() => {
    setChipInstant(false)
  }, [routePair.fromId, routePair.toId])
  // The OTW pill on a docked sheet. dockActive: it acts for the station. riding: off its resting
  // spot, so above the sheet. otwOpen: its choices are showing.
  const [dockActive, setDockActive] = useState(false)
  const [riding, setRiding] = useState(false)
  const [otwOpen, setOtwOpen] = useState(false)
  const pillWrapRef = useRef<HTMLDivElement>(null)
  const ridingRef = useRef(false)
  const dockActiveRef = useRef(false)
  // Kept even while resting, so the pill can catch up at once.
  const lastFrameRef = useRef<{ h: number, progress: number, dockCentreY: number | null, otwTarget: DockTarget | null }>({ h: 0, progress: 0, dockCentreY: null, otwTarget: null })
  // Where the pill starts from.
  const pillRestRef = useRef<{ left: number, bottom: number, w: number, h: number } | null>(null)
  // To work out its resting spot from where it is now.
  const pillTranslateRef = useRef(0)
  // See handleDockChange.
  const fadeOutRef = useRef<Animation | null>(null)
  // A new selection starts closed.
  useEffect(() => {
    setOtwOpen(false)
  }, [selectedStation, selectedHubSlug])
  // Called every frame by the sheet, without rendering. Fades by halfway up.
  /** Keep the pill level with the dock, as measured. Never below its resting spot. */
  const placePill = useCallback((h: number, progress: number, dockCentreY: number | null, otwTarget: DockTarget | null = null) => {
    const wrap = pillWrapRef.current
    if (!wrap) return
    const button = wrap.querySelector<HTMLElement>('button')
    const clearMorph = () => {
      if (!button) return
      for (const prop of ['width', 'height', 'border-radius', 'box-shadow']) button.style.removeProperty(prop)
    }
    // Grow into the page's OTW, above peek only.
    if (otwTarget && dockCentreY !== null && button && progress > 0) {
      if (!pillRestRef.current) {
        clearMorph()
        const translate = wrap.style.translate
        wrap.style.translate = '0 0'
        const box = button.getBoundingClientRect()
        pillRestRef.current = { left: box.left, bottom: box.bottom, w: box.width, h: box.height }
        wrap.style.translate = translate
      }
      const rest = pillRestRef.current
      const lerp = (from: number, to: number) => from + (to - from) * progress
      const height = lerp(rest.h, otwTarget.h)
      const tx = lerp(rest.left, otwTarget.x) - rest.left
      // Rides like the pin. Anchored at the bottom, so it grows up.
      const centreY = dockCentreY + progress * (otwTarget.y + otwTarget.h / 2 - DOCK_CENTRE_PX)
      const ty = centreY - (rest.bottom - height / 2)
      pillTranslateRef.current = ty
      wrap.style.translate = `${tx}px ${ty}px`
      button.style.width = `${lerp(rest.w, otwTarget.w)}px`
      button.style.height = `${height}px`
      // Take on the row's corners and shadow.
      const start = lerp(rest.h / 2, otwTarget.rs)
      const end = lerp(rest.h / 2, otwTarget.re)
      button.style.borderRadius = `${start}px ${end}px ${end}px ${start}px`
      button.style.boxShadow = `0 ${lerp(10, 1)}px ${lerp(15, 3)}px ${lerp(-3, 0)}px rgb(0 0 0 / 0.1), 0 ${lerp(4, 1)}px ${lerp(6, 2)}px ${lerp(-4, -1)}px rgb(0 0 0 / 0.1)`
      // Swap at app.css's threshold. The row takes taps a little earlier.
      wrap.style.setProperty('--pill-fade', progress <= 0.9995 ? '1' : '0')
      wrap.style.setProperty('--pill-events', progress <= 0.99 ? 'auto' : 'none')
      return
    }
    if (pillRestRef.current) {
      clearMorph()
      pillRestRef.current = null
    }
    let target: number
    if (dockCentreY !== null) {
      const box = wrap.getBoundingClientRect()
      const restCentreY = box.top + box.height / 2 - pillTranslateRef.current
      target = dockCentreY - restCentreY
    } else {
      target = PILL_RIDE_OFFSET_PX - h
    }
    const translate = Math.min(0, target)
    pillTranslateRef.current = translate
    wrap.style.translate = `0 ${translate}px`
    const fade = Math.max(0, 1 - 2 * progress)
    wrap.style.setProperty('--pill-fade', String(fade))
    // No taps once faded, or it blocks the page's OTW.
    wrap.style.setProperty('--pill-events', fade > 0.05 ? 'auto' : 'none')
  }, [])
  const lastFrameAtRef = useRef(0)
  const handlePillFrame = useCallback((h: number, progress: number, dockCentreY: number | null, otwTarget: DockTarget | null) => {
    lastFrameRef.current = { h, progress, dockCentreY, otwTarget }
    lastFrameAtRef.current = performance.now()
    if (!ridingRef.current) return
    placePill(h, progress, dockCentreY, otwTarget)
    // Back in place. Only while closing; an opening sheet starts at 0 too.
    if (h <= 0.5 && !dockActiveRef.current) {
      ridingRef.current = false
      setRiding(false)
    }
  }, [placePill])
  useEffect(() => {
    dockActiveRef.current = dockActive
    if (dockActive) {
      // Docked again, so show it.
      fadeOutRef.current?.cancel()
      fadeOutRef.current = null
      ridingRef.current = true
      setRiding(true)
      placePill(lastFrameRef.current.h, lastFrameRef.current.progress, lastFrameRef.current.dockCentreY, lastFrameRef.current.otwTarget)
    }
  }, [dockActive, placePill])
  /**
   * Fade in place, then reset, when the sheet is removed without closing. A Web Animation, since
   * the entrance holds the opacity.
   */
  const fadePillOut = useCallback(() => {
    const wrap = pillWrapRef.current
    if (!wrap || !ridingRef.current || fadeOutRef.current) return
    const easing = getComputedStyle(wrap).getPropertyValue('--ease-ios-spring').trim() || 'ease-out'
    const fade = wrap.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing, fill: 'forwards' })
    fadeOutRef.current = fade
    fade.onfinish = () => {
      if (fadeOutRef.current !== fade) return
      if (!dockActiveRef.current) {
        placePill(0, 0, null)
        ridingRef.current = false
        setRiding(false)
      }
      // Two frames, so it is below the sheets first.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (fadeOutRef.current !== fade) return
        fadeOutRef.current = null
        fade.cancel()
      }))
    }
  }, [placePill])
  /** A closing sheet carries the pill home. One removed at once needs a fade. */
  const handleDockChange = useCallback((docked: boolean) => {
    setDockActive(docked)
    if (docked) return
    // Wait for more frames before deciding.
    window.setTimeout(() => {
      const stale = performance.now() - lastFrameAtRef.current > 100
      if (stale && !dockActiveRef.current) fadePillOut()
    }, 150)
  }, [fadePillOut])
  const detailSurfaceOpen = isSurfaceOpen({
    station: selectedStation,
    hubSlug: selectedHubSlug,
    hubMemberId: selectedHubMember,
    lineKey: openLineKey,
    fare: fareSheet
  })
  // The surface is leaving but its selection is still set. For what must move along with it.
  const [surfaceDismissing, setSurfaceDismissing] = useState(false)
  // Any open surface cancels it.
  useEffect(() => {
    if (detailSurfaceOpen) setSurfaceDismissing(false)
  }, [detailSurfaceOpen])
  const beginSurfaceDismiss = useCallback(() => setSurfaceDismissing(true), [])

  // Desktop: a pane covers the title's corner. Keep `isDesktop`, for a resize with a pane open.
  const paneCoversChrome = isDesktop && detailSurfaceOpen
  const pillVisible = chromeVisible && !paneCoversChrome
  // Bump to close the line sheet with its exit. Clearing openLineKey skips it.
  const [lineCloseSignal, setLineCloseSignal] = useState(0)

  // What the surface shows. The pane stack closes when it changes.
  const baseSelectionKey = selectedStation
    ? `station:${selectedStation.operator}/${selectedStation.code}`
    : selectedHubSlug
      ? `hub:${selectedHubSlug}`
      // A line is a base card too, or its stops leave the map.
      : openLineKey && `line:${openLineKey}`
  // Pick-an-origin mode
  // A route replaces the shown line; two fades compete.
  useEffect(() => {
    if (routePair.fromId || routePair.toId) {
      endIsolate()
      setLineChoices(null)
    }
  // endIsolate is stable.
  }, [routePair.fromId, routePair.toId])

  // The end the next tap fills, or null. Not the station; that is in routePair.
  const [pickingEndpoint, setPickingEndpoint] = useState<'from' | 'to' | null>(null)
  // Lifts the rail over an open card.
  const [railSearching, setRailSearching] = useState(false)
  // Desktop: an open card takes the rail's place.
  const paneAtTop = paneCoversChrome && pickingEndpoint === null
  // The rail returns as the card starts leaving.
  const railYields = paneAtTop && !surfaceDismissing
  // Whether any end is armed.
  const pickingOrigin = pickingEndpoint !== null

  /** The only way to open a surface, so two are never open. */
  const openDetailSurface = (open: OpenSurface) => {
    const next = openSurface(
      { station: selectedStation, hubSlug: selectedHubSlug, hubMemberId: selectedHubMember, lineKey: openLineKey, fare: fareSheet },
      open
    )
    setSelectedStation(next.station)
    setSelectedHubSlug(next.hubSlug)
    setSelectedHubMember(next.hubMemberId)
    setOpenLineKey(next.lineKey)
    setFareSheet(next.fare)
  }
  const openFareSheet = (snap: 'peek' | 'full') => openDetailSurface({ kind: 'fare', snap })
  /**
   * Show a line from the station sheet. Undefined without its geometry, which keeps the plain link.
   * Must be stable.
   */
  const handleIsolateLine = useCallback((key: string) => {
    // On desktop, PaneLink opens the card.
    if (!beginIsolate(key, { ownSheet: !isDesktop })) return
    // The station stays open under a pushed card. Only phones replace it.
    if (isDesktop) return

    setIsolateOrigin(selectedStation)
    // Fade now; the sheet is replaced, not closed.
    fadePillOut()
    // Drop the spotlight too. beginIsolate already closed the sheet.
    beginSpotlightExit()
  // What beginIsolate reads, plus the origin and the deck.
  }, [linesManifest, workingPoints, labelPointsManifest, selectedStation, isDesktop, fadePillOut])

  // End the isolate when its card leaves. Never just because the deck is empty; endIsolate would
  // close an unrelated sheet.
  const hadLinePaneRef = useRef(false)
  const handleDeckPanes = useCallback((panes: readonly PaneDescriptor[]) => {
    const hasLinePane = panes.some(pane => pane.kind === 'line')
    const lost = hadLinePaneRef.current && !hasLinePane
    hadLinePaneRef.current = hasLinePane
    if (lost) endIsolate()
  }, [])

  const handleSelectDeparture = useCallback((end: 'from' | 'to') => {
    if (!selectedStation) return
    // Pin this end now, then arm the other.
    setRouteEndpoint(end, `${selectedStation.operator}-${selectedStation.code}`)
    setPickingEndpoint(end === 'to' ? 'from' : 'to')
  }, [selectedStation, setRouteEndpoint])
  /** From a hub's sheet, which names its member. */
  const handleHubSelectDeparture = useCallback((stationId: string, end: 'from' | 'to') => {
    setRouteEndpoint(end, stationId)
    setPickingEndpoint(end === 'to' ? 'from' : 'to')
  }, [setRouteEndpoint])

  // `target` is where to go, `rendered` is what is drawn. Equal while dragging, eased otherwise.
  const targetRef = useRef<Transform>({ tx: 0, ty: 0, scale: 1 })
  const renderedRef = useRef<Transform>({ tx: 0, ty: 0, scale: 1 })
  // The target, never the drawn frame.
  const transformRef = targetRef
  const gestureActiveRef = useRef(false)

  const pointersRef = useRef<Map<number, { x: number, y: number }>>(new Map())
  const pinchStartRef = useRef<{ dist: number, scale: number, centerX: number, centerY: number } | null>(null)
  // Where each pointer went down and how far it moved, to tell taps from drags.
  const tapTrackRef = useRef<Map<number, {
    startX: number
    startY: number
    maxDist: number
    pointerType: string
  }>>(new Map())
  // For flings.
  const velocitySamplesRef = useRef<Map<number, Array<{ t: number, x: number, y: number }>>>(new Map())
  // In CSS px/ms.
  const inertiaRef = useRef<{ vx: number, vy: number } | null>(null)
  // For easing at any frame rate.
  const lastFrameTimeRef = useRef<number>(0)

  // The spotlight. `lastFade` and `lastRing` are what was drawn last, so a change starts from there.
  const spotlightRef = useRef<{
    point: Point
    /** Null when no name is drawn. See beginSpotlight. */
    label: Point | null
    color: [number, number, number]
    phase: 'in' | 'hold' | 'out'
    phaseStart: number
    fadeFrom: number
    ringFrom: number
    lastFade: number
    lastRing: number
  } | null>(null)
  // The line shown alone, with the spotlight's phases. Its shapes are looked up once.
  // Lines sharing the tapped stroke, to choose from. Null without a choice.
  const [lineChoices, setLineChoices] = useState<string[] | null>(null)

  const isolateRef = useRef<{
    key: string
    shapes: CutShape[]
    phase: 'in' | 'hold' | 'out'
    phaseStart: number
    fadeFrom: number
    /** Where this phase began, so an exit starts from there. */
    openFrom: number
    lastFade: number
    /** What was drawn last, for a switch. */
    lastOpen: number
    /** The previous line, closing. `from` is how open it was. */
    closing: { shapes: CutShape[], from: number } | null
  } | null>(null)

  // A camera flight. It moves both transforms, so the easing does nothing.
  const flyToRef = useRef<{ from: Transform, to: Transform, start: number, duration: number } | null>(null)
  // The route's fade. `lastAlpha` is where a change starts.
  const routeAnimRef = useRef<{ visible: boolean, phaseStart: number, alphaFrom: number, lastAlpha: number }>({
    visible: false,
    phaseStart: 0,
    alphaFrom: 0,
    lastAlpha: 0
  })
  // The map's fade under a route, apart from the route's own. Only with a line drawn, not for pins alone.
  const routeScrimAnimRef = useRef<{ visible: boolean, phaseStart: number, alphaFrom: number, lastAlpha: number }>({
    visible: false,
    phaseStart: 0,
    alphaFrom: 0,
    lastAlpha: 0
  })
  // Waits for the first frame. Any gesture cancels it.
  const pendingFitRef = useRef<{ bbox: RouteOverlayModel['bbox'], hasPolyline: boolean } | null>(null)
  // Once per pair, or a refresh moves the camera.
  const fittedPairRef = useRef<string | null>(null)
  // For double taps.
  const lastTapRef = useRef<{ t: number, x: number, y: number, wasEmpty: boolean } | null>(null)
  // The ref avoids setting state every frame.
  const [isZoomedIn, setIsZoomedIn] = useState(false)
  const isZoomedInRef = useRef(false)
  // For Canvas2D and reduced motion.
  const [ripples, setRipples] = useState<Array<{ id: number, x: number, y: number }>>([])
  const rippleIdRef = useRef(0)
  // For WebGL: presses and ripples.
  const impulsesRef = useRef<ImpulseState[]>([])
  const pressByPointerRef = useRef(new Map<number, number>())

  // The line's colour for the halo. The same URL as StationSheet, so no extra request.
  const { data: spotlightStation } = useSWR<StandardResponse<Station>>(
    selectedStation && !getUnservedStation(selectedStation.operator, selectedStation.code)
      ? new URL(`/stations/${selectedStation.operator}/${selectedStation.code}`, import.meta.env.VITE_API_BASE_URL).href
      : null,
    fetcher
  )
  useEffect(() => {
    const spot = spotlightRef.current
    if (!spot || !selectedStation) return
    const color = resolveLine(spotlightStation?.data?.lines?.[0])?.colorCode
    if (!color) return
    // Compare the station, not the id, which can have a suffix.
    if (pointStationId(spot.point) !== `${selectedStation.operator}-${selectedStation.code}`) return
    spot.color = hexToRgb01(color)
    markDirty()
  }, [spotlightStation, selectedStation, resolveLine, markDirty])

  /** The header's colours: the station's lines. Empty while loading. */
  const stationTints = useMemo(() => {
    const keys = spotlightStation?.data?.lines
    if (!keys?.length || !selectedStation) return []
    return sortLineKeysForDisplay(keys, selectedStation.operator)
      .map(key => resolveLine(key)?.colorCode)
      .filter((colour): colour is NonNullable<typeof colour> => !!colour)
  }, [spotlightStation, selectedStation, resolveLine])
  /** The fare sheet's: the lines ridden. */
  const routeTints = useMemo(() => {
    const colours: string[] = []
    for (const step of activeJourney?.steps ?? []) {
      if (step.type !== 'BOARD') continue
      const colour = resolveLine(step.line)?.colorCode
      if (colour && colours[colours.length - 1] !== colour) colours.push(colour)
    }
    return colours
  }, [activeJourney, resolveLine])
  const lineTints = useMemo(() => {
    const colour = resolveLine(openLineKey ?? undefined)?.colorCode
    return colour ? [colour] : []
  }, [openLineKey, resolveLine])

  /** Fade out from what is shown. Safe to call twice. */
  const beginSpotlightExit = useCallback(() => {
    const spot = spotlightRef.current
    if (!spot || spot.phase === 'out') return
    spot.phase = 'out'
    spot.phaseStart = performance.now()
    spot.fadeFrom = spot.lastFade
    spot.ringFrom = spot.lastRing
    markDirty()
  }, [markDirty])

  // Escape closes the credits. Taps outside already do.
  useEffect(() => {
    if (!attributionOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAttributionOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [attributionOpen])

  // In case the selection was cleared without a sheet closing.
  useEffect(() => {
    if (selectedStation || selectedHubSlug) return
    beginSpotlightExit()
  }, [selectedStation, selectedHubSlug, beginSpotlightExit])

  useLayoutEffect(() => {
    if (!viewportRef.current) return
    const el = viewportRef.current
    const update = () => {
      const rect = el.getBoundingClientRect()
      viewportRectRef.current = rect
      setViewportSize({ w: rect.width, h: rect.height })
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => {
      ro.disconnect()
      viewportRectRef.current = null
    }
  }, [manifest])

  // The smallest scale, with a small bleed.
  const mapW = manifest?.viewBox[2] ?? 0
  const mapH = manifest?.viewBox[3] ?? 0
  const minScale = minScaleFor(viewportSize.w, viewportSize.h, mapW, mapH)

  // Start at Manggarai at 50%. Until the points load, use the centre, unless the user has moved the map.
  const didCenterRef = useRef(false)
  const provisionalCenterRef = useRef<Transform | null>(null)
  useEffect(() => {
    if (didCenterRef.current) return
    if (!viewportSize.w || !viewportSize.h || !mapW || !mapH) return

    const provisional = provisionalCenterRef.current
    const current = targetRef.current
    if (provisional && (
      current.tx !== provisional.tx
      || current.ty !== provisional.ty
      || current.scale !== provisional.scale
    )) {
      didCenterRef.current = true
      return
    }

    const fitScale = Math.max(viewportSize.w / mapW, viewportSize.h / mapH)
    const initialScale = Math.max(fitScale, 0.5)

    const anchor = pointsManifest?.points.find(p => p.id === 'KCI-MRI')
    const anchorX = anchor ? (anchor.ax + anchor.bx) / 2 : mapW / 2
    const anchorY = anchor ? (anchor.ay + anchor.by) / 2 : mapH / 2

    const tx = viewportSize.w / 2 - anchorX * initialScale
    const ty = viewportSize.h / 2 - anchorY * initialScale
    const initial = clampTransform(
      { tx, ty, scale: initialScale },
      viewportSize.w, viewportSize.h, mapW, mapH, fitScale
    )
    targetRef.current = initial
    renderedRef.current = initial
    markDirty()
    provisionalCenterRef.current = initial
    // Done, or there is no such point.
    if (anchor || pointsManifest) didCenterRef.current = true
  }, [viewportSize.w, viewportSize.h, mapW, mapH, pointsManifest, markDirty])

  // Recover from a lost WebGL context. A new epoch remounts the canvas and builds a new renderer.
  // The camera and selection are in refs, so they survive.
  const [contextEpoch, setContextEpoch] = useState(0)
  const [recoveryState, setRecoveryState] = useState<RecoveryState>('idle')
  const recoveryRef = useRef<RecoveryController | null>(null)
  if (!recoveryRef.current) {
    recoveryRef.current = createRecoveryController({
      rebuild: () => setContextEpoch(epoch => epoch + 1),
      isPageVisible: () => document.visibilityState === 'visible',
      onStateChange: setRecoveryState
    })
  }
  const recovery = recoveryRef.current
  // In pairs; React can run this again without unmounting.
  useEffect(() => {
    recovery.activate()
    return () => recovery.deactivate()
  }, [recovery])

  // The event may not have arrived, so check on every return. Duplicates are fine.
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return
      if (rendererRef.current?.isContextLost()) recovery.notifyLost()
      recovery.notifyVisible()
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => document.removeEventListener('visibilitychange', onVisibilityChange)
  }, [recovery])

  /** Free the tiles in the background, or Android kills the context. They reload on return. */
  const releaseTilesRef = useRef<() => void>(() => {})
  useEffect(() => {
    let timer: number | null = null
    const cancel = () => {
      if (timer === null) return
      window.clearTimeout(timer)
      timer = null
    }
    const release = () => {
      cancel()
      rendererRef.current?.releaseTiles()
    }
    releaseTilesRef.current = release

    const onHidden = () => {
      cancel()
      // Not for a quick look away.
      timer = window.setTimeout(release, HIDDEN_RELEASE_DELAY_MS)
    }
    const onVisible = () => {
      cancel()
      // Stale after a gap.
      lastFrameTimeRef.current = 0
      inertiaRef.current = null
      const renderer = rendererRef.current
      if (renderer && viewportSize.w && viewportSize.h) {
        renderer.resize(viewportSize.w, viewportSize.h, renderDpr(window.devicePixelRatio))
      }
      markDirty()
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') onHidden()
      else onVisible()
    }

    document.addEventListener('visibilitychange', onVisibilityChange)
    // A frozen or closing page runs no timers.
    document.addEventListener('freeze', release)
    window.addEventListener('pagehide', release)
    return () => {
      cancel()
      document.removeEventListener('visibilitychange', onVisibilityChange)
      document.removeEventListener('freeze', release)
      window.removeEventListener('pagehide', release)
    }
  }, [viewportSize.w, viewportSize.h, markDirty])

  // Read after mount; the server has no localStorage.
  const [glDebugEnabled, setGlDebugEnabled] = useState(false)
  useEffect(() => setGlDebugEnabled(isMapGlDebugEnabled()), [])

  const glDebugApi = useMemo<MapGlDebugApi>(() => ({
    lose: () => rendererRef.current?.debug?.loseContext(),
    restore: () => rendererRef.current?.debug?.restoreContext(),
    isLost: () => rendererRef.current?.isContextLost() ?? false,
    releaseTiles: () => releaseTilesRef.current(),
    camera: () => ({ ...renderedRef.current }),
    stats: () => {
      const renderer = rendererRef.current
      const tiles = renderer?.tileStats() ?? { count: 0, bytes: 0 }
      const { count, bytes } = tiles
      return {
        kind: renderer?.kind ?? null,
        count,
        bytes,
        megabytes: bytes / (1024 * 1024),
        queued: tiles.queued ?? 0,
        ready: tiles.ready ?? 0,
        uploadMs: tiles.uploadMs ?? 0,
        frameP95: frameP95(),
        epoch: contextEpoch,
        // From the controller, not the state copy.
        recovery: recovery.state(),
        attempts: recovery.attempts(),
        contextLost: renderer?.isContextLost() ?? false
      }
    }
  }), [contextEpoch, recovery])
  useMapGlDebugApi(glDebugEnabled, glDebugApi)

  // Runs again on contextEpoch, for the new canvas.
  useEffect(() => {
    // The canvas this ran on; the ref has already changed at cleanup.
    const canvas = canvasRef.current
    if (!manifest || !canvas) return

    // 2D only on the first and last tries. After a context loss it would use as much memory.
    const isFirstAttempt = contextEpoch === 0
    const isLastAttempt = recovery.attempts() >= MAX_RECOVERY_ATTEMPTS - 1
    let renderer: Renderer
    try {
      renderer = createRenderer(
        canvas,
        manifest,
        '/maps/fdtj/',
        markDirty,
        {
          allowCanvas2DFallback: isFirstAttempt || isLastAttempt,
          // By the same signal as pickMaxTier.
          tileBudgetCeilingBytes: pickMaxTier('webgl2', viewportSize.w) > 2
            ? DESKTOP_TILE_BUDGET_CEILING_BYTES
            : PHONE_TILE_BUDGET_CEILING_BYTES
        }
      )
    } catch (err) {
      console.warn('[map] renderer creation failed', err)
      recovery.notifyAttemptFailed()
      return
    }
    rendererRef.current = renderer
    recovery.notifyAttemptSucceeded()

    /**
     * preventDefault, or the context never returns. Don't wait for webglcontextrestored, which may
     * not come.
     */
    const onContextLost = (ev: Event) => {
      ev.preventDefault()
      console.warn('[map] WebGL context lost; scheduling recovery')
      recovery.notifyLost()
    }
    canvas.addEventListener('webglcontextlost', onContextLost)

    const dpr = renderDpr(window.devicePixelRatio)
    const rect = canvas.getBoundingClientRect()
    if (rect.width && rect.height) {
      renderer.resize(rect.width, rect.height, dpr)
    }
    markDirty()
    return () => {
      // Before disposing, which fires this too.
      canvas.removeEventListener('webglcontextlost', onContextLost)
      renderer.dispose()
      rendererRef.current = null
    }
  }, [manifest, contextEpoch, recovery, markDirty])

  // Again on contextEpoch, or a new renderer has no points.
  useEffect(() => {
    if (!rendererRef.current) return
    // Pins only distract here.
    rendererRef.current.setPoints(debugTrace ? [] : hitPoints)
    // So placed pills show.
    rendererRef.current.setDebugHitboxes(debugHitboxes || authorMode)
    rendererRef.current.setSurfaceVisible(surfaceVisible)
  }, [hitPoints, debugHitboxes, authorMode, debugTrace, surfaceVisible, manifest, contextEpoch])

  // Again on contextEpoch. On clear, keep it until it has faded.
  useEffect(() => {
    const renderer = rendererRef.current
    if (!renderer) return
    if (routeModel) {
      renderer.setRouteOverlay(routeModel.overlay)
      return
    }
    const timer = window.setTimeout(() => {
      rendererRef.current?.setRouteOverlay(null)
    }, ROUTE_FADE_MS + 50)
    return () => window.clearTimeout(timer)
  }, [routeModel, manifest, contextEpoch])

  // In a ref for the frame loop. Keep above the effect that queues the fit.
  // The rail column's height, measured on the wrapper. surfaceInset decides if it matters.
  const railColumnRef = useRef<HTMLDivElement>(null)
  const [railCardPx, setRailCardPx] = useState(0)
  useLayoutEffect(() => {
    const el = railColumnRef.current
    if (!el || typeof ResizeObserver === 'undefined') {
      // Phones have no column.
      setRailCardPx(0)
      return
    }
    const measure = () => setRailCardPx(Math.round(el.getBoundingClientRect().height))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => {
      ro.disconnect()
      setRailCardPx(0)
    }
  }, [isDesktop])
  const surfaceInsetRef = useRef(surfaceInset({
    isDesktop: false,
    surfaceOpen: false,
    hasPair: false,
    viewportH: 0,
    panePx: SIDE_PANE_OCCUPIED_PX,
    peekFraction: PEEK_FRACTION,
    chipPx: CHIP_CLEARANCE_PX
  }))
  // The phone's floating header. Uses the last height, so the next selection starts right.
  const floatingHeaderOpen = !isDesktop && !!(selectedStation || selectedHubSlug || openLineKey || fareSheet) && !surfaceDismissing
  // Mounted through a drag, since it holds the pointer.
  const chipShown = !isDesktop && !!(routePair.fromId && routePair.toId) && (!fareSheet || chipDragging)
  // With its margin. The constant until measured.
  const chipClearancePx = chipPx > 0 ? chipPx + 12 : CHIP_CLEARANCE_PX
  // The buttons sit 8px above the card, also while the sheet is open from it.
  const cornerLift = (chipShown || chipRects) && chipPx > 0 ? { bottom: chipPx + 12 + 8 } : undefined
  // The entrance holds opacity and transform.
  const cornerKnock: CSSProperties = {
    transition: 'filter 200ms var(--ease-ios-spring), scale 200ms var(--ease-ios-spring)',
    ...(cornerKnocked && { filter: 'opacity(0)', scale: '0.9', pointerEvents: 'none' })
  }
  const clampInsetT = floatingHeaderOpen ? (floatingHeaderPx || FLOATING_HEADER_FALLBACK_PX) : 0
  // Station and hub sheets dock their actions, the fare sheet once it has a pair.
  const fareDocked = !!fareSheet && !!(routePair.fromId && routePair.toId)
  const dockInsetPx = !isDesktop && !!(selectedStation || selectedHubSlug || fareDocked) && !surfaceDismissing ? DOCK_RESERVE_PX : 0
  /** In render, since the clamp needs it too. The ref copies it, so they agree. */
  const surfaceInsetValue = useMemo(() => surfaceInset({
    isDesktop,
    // Released as the card starts leaving.
    surfaceOpen: detailSurfaceOpen && !surfaceDismissing,
    hasPair: !!(routePair.fromId && routePair.toId),
    viewportH: viewportSize.h,
    panePx: SIDE_PANE_OCCUPIED_PX,
    peekFraction: PEEK_FRACTION,
    chipPx: chipClearancePx,
    // Only once larger than the pill.
    railCardPx: railCardPx > RAIL_PILL_RESERVED_PX ? railCardPx : 0,
    headerPx: clampInsetT,
    dockPx: dockInsetPx
  }), [isDesktop, detailSurfaceOpen, surfaceDismissing, routePair, viewportSize.h, railCardPx, clampInsetT, dockInsetPx, chipClearancePx])
  // Lets the west of the map slide out from under the pane.
  const clampInsetL = surfaceInsetValue.left
  // Lets the south slide out from under the sheet. Never count the chip, which hides little. Always
  // the peek height.
  const clampInsetB = !isDesktop && detailSurfaceOpen && !surfaceDismissing
    ? Math.round(viewportSize.h * PEEK_FRACTION) + dockInsetPx
    : 0
  // For the frame loop. Apart from surfaceInsetRef, which counts the chip.
  const clampInsetRef = useRef({ l: 0, b: 0, t: 0 })
  useEffect(() => {
    surfaceInsetRef.current = surfaceInsetValue
    clampInsetRef.current = { l: clampInsetL, b: clampInsetB, t: clampInsetT }
    dirtyRef.current = true
  }, [surfaceInsetValue, clampInsetL, clampInsetB, clampInsetT])

  // Start both fades, and queue one fit per pair.
  useEffect(() => {
    const show = routeModel !== null
    const hasPolyline = routeModel !== null && routeModel.overlay.segments.length > 0
    const now = performance.now()
    const anim = routeAnimRef.current
    if (show !== anim.visible) {
      anim.visible = show
      anim.phaseStart = now
      anim.alphaFrom = anim.lastAlpha
    }
    // The map fades only for a line, not pins. Starts from what is drawn.
    const scrimAnim = routeScrimAnimRef.current
    if (hasPolyline !== scrimAnim.visible) {
      scrimAnim.visible = hasPolyline
      scrimAnim.phaseStart = now
      scrimAnim.alphaFrom = scrimAnim.lastAlpha
    }
    // markDirty, not dirtyRef; the loop may be parked.
    markDirty()

    if (routeModel) {
      const pairKey = `${routePair.fromId}|${routePair.toId}`
      if (fittedPairRef.current !== pairKey) {
        // Only a drawn line uses up the pair's one flight.
        if (hasPolyline) fittedPairRef.current = pairKey
        pendingFitRef.current = { bbox: routeModel.bbox, hasPolyline }
      }
    } else {
      pendingFitRef.current = null
      fittedPairRef.current = null
    }
  }, [routeModel, routePair, markDirty])

  // Resize the drawing buffer.
  useEffect(() => {
    if (!rendererRef.current) return
    if (!viewportSize.w || !viewportSize.h) return
    rendererRef.current.resize(viewportSize.w, viewportSize.h, renderDpr(window.devicePixelRatio))
    markDirty()
  }, [viewportSize.w, viewportSize.h, markDirty])

  // Browser zoom changes the DPR.
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    let mql = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`)
    const handler = () => {
      // Watch the real ratio. The clamped one would never match again.
      const rawDpr = window.devicePixelRatio || 1
      if (rendererRef.current && viewportSize.w && viewportSize.h) {
        rendererRef.current.resize(viewportSize.w, viewportSize.h, renderDpr(rawDpr))
        markDirty()
      }
      mql.removeEventListener('change', handler)
      mql = window.matchMedia(`(resolution: ${rawDpr}dppx)`)
      mql.addEventListener('change', handler)
    }
    mql.addEventListener('change', handler)
    return () => mql.removeEventListener('change', handler)
  }, [viewportSize.w, viewportSize.h])

  // Transforms live in refs.

  // Eases, flings and draws, then parks when idle. markDirty() wakes it.
  useEffect(() => {
    let stopped = false
    let scheduled = false
    // Once per run; it never changes.
    let cachedMaxTier: Tier | null = null
    let cachedTierKind: Renderer['kind'] | null = null
    const schedule = () => {
      if (stopped || scheduled) return
      scheduled = true
      rafRef.current = requestAnimationFrame(tick)
    }
    const tick = (now: number) => {
      scheduled = false
      if (stopped) return
      const renderer = rendererRef.current
      if (!renderer || !viewportSize.w || !viewportSize.h) {
        // Park until these exist.
        return
      }
      // A loss while visible. Also stops drawing, or tiles reload forever.
      if (renderer.isContextLost()) {
        recovery.notifyLost()
        schedule()
        return
      }
      const last = lastFrameTimeRef.current || now
      const dt = Math.min(64, now - last) // at most 64ms, after a stall
      // Unclamped, to record stalls. Skip the first frame after waking.
      if (lastFrameTimeRef.current !== 0) recordFrameInterval(now - last)
      lastFrameTimeRef.current = now

      // Moves both transforms. Any gesture cancels it.
      const fly = flyToRef.current
      if (fly && !gestureActiveRef.current) {
        const p = fly.duration > 0 ? Math.min(1, (now - fly.start) / fly.duration) : 1
        const e = easeCameraFlight(p)
        const mixed = {
          tx: fly.from.tx + (fly.to.tx - fly.from.tx) * e,
          ty: fly.from.ty + (fly.to.ty - fly.from.ty) * e,
          scale: fly.from.scale + (fly.to.scale - fly.from.scale) * e
        }
        targetRef.current = mixed
        renderedRef.current = mixed
        if (p >= 1) flyToRef.current = null
        dirtyRef.current = true
      }

      // Slow the fling down.
      const inertia = inertiaRef.current
      if (inertia && !gestureActiveRef.current) {
        const decay = Math.exp(-dt / INERTIA_TAU_MS)
        const target = targetRef.current
        // The average speed over this frame.
        const avgVx = inertia.vx * (1 + decay) / 2
        const avgVy = inertia.vy * (1 + decay) / 2
        targetRef.current = clampTransform(
          { tx: target.tx + avgVx * dt, ty: target.ty + avgVy * dt, scale: target.scale },
          viewportSize.w, viewportSize.h, mapW, mapH, minScale,
          clampInsetRef.current.l, clampInsetRef.current.b, clampInsetRef.current.t
        )
        inertia.vx *= decay
        inertia.vy *= decay
        if (Math.hypot(inertia.vx, inertia.vy) < INERTIA_MIN_VELOCITY) {
          inertiaRef.current = null
        }
        dirtyRef.current = true
      }

      // Equal while dragging, eased otherwise.
      const target = targetRef.current
      const rendered = renderedRef.current
      const dtx = target.tx - rendered.tx
      const dty = target.ty - rendered.ty
      const dscale = target.scale - rendered.scale
      const moved = Math.abs(dtx) + Math.abs(dty) > 0.05 || Math.abs(dscale) > 1e-5
      if (moved) {
        if (gestureActiveRef.current) {
          renderedRef.current = target
        } else {
          const alpha = 1 - Math.exp(-dt / LERP_TAU_MS)
          renderedRef.current = {
            tx: rendered.tx + dtx * alpha,
            ty: rendered.ty + dty * alpha,
            scale: rendered.scale + dscale * alpha
          }
        }
        dirtyRef.current = true
      }

      // Redraws only while fading, not while held.
      const spot = spotlightRef.current
      let spotFade = 0
      let spotRing = 0
      // How far the holes are open. Neither the fade nor the ring can tell.
      let spotOpen = 0
      if (spot) {
        const elapsed = now - spot.phaseStart
        if (spot.phase === 'in') {
          const p = Math.min(1, elapsed / SPOTLIGHT_IN_MS)
          const e = 1 - Math.pow(1 - p, 3) // easeOutCubic
          spotFade = spot.fadeFrom + (SELECTION_FADE_MAX - spot.fadeFrom) * e
          spotRing = spot.ringFrom + (1 - spot.ringFrom) * e
          spotOpen = e
          // Draw the last frame too, or it stays one short.
          dirtyRef.current = true
          if (p >= 1) spot.phase = 'hold'
        } else if (spot.phase === 'hold') {
          spotFade = SELECTION_FADE_MAX
          spotRing = 1
          spotOpen = 1
        } else {
          const p = Math.min(1, elapsed / SPOTLIGHT_OUT_MS)
          spotFade = spot.fadeFrom * (1 - p)
          spotRing = spot.ringFrom * (1 - p)
          spotOpen = 1 - p
          if (p >= 1) spotlightRef.current = null
          dirtyRef.current = true
        }
      }

      // The same timing as the spotlight.
      const iso = isolateRef.current
      let isolateFade = 0
      // How far the holes are open; the fade may start full.
      let isolateOpen = 0
      // The previous line, fading out as the new one fades in.
      let isolateClosing: { shapes: CutShape[], openProgress: number } | null = null
      if (iso) {
        const elapsed = now - iso.phaseStart
        if (iso.phase === 'in') {
          const p = Math.min(1, elapsed / SPOTLIGHT_IN_MS)
          const e = 1 - Math.pow(1 - p, 3)
          isolateFade = iso.fadeFrom + (SELECTION_FADE_MAX - iso.fadeFrom) * e
          isolateOpen = e
          if (iso.closing) {
            const shrink = iso.closing.from * (1 - e)
            if (shrink > 0) isolateClosing = { shapes: iso.closing.shapes, openProgress: shrink }
            else iso.closing = null
          }
          // Draw the last frame too, or the old line stays.
          dirtyRef.current = true
          if (p >= 1) iso.phase = 'hold'
        } else if (iso.phase === 'hold') {
          isolateFade = SELECTION_FADE_MAX
          isolateOpen = 1
          // The switch is done.
          iso.closing = null
        } else {
          const p = Math.min(1, elapsed / SPOTLIGHT_OUT_MS)
          isolateFade = iso.fadeFrom * (1 - p)
          // Fade out from openFrom, not 1, or it jumps.
          isolateOpen = iso.openFrom * (1 - p)
          // Let the previous line finish leaving.
          if (iso.closing) {
            const out = iso.closing.from * (1 - p)
            if (out > 0) isolateClosing = { shapes: iso.closing.shapes, openProgress: out }
            else iso.closing = null
          }
          if (p >= 1) isolateRef.current = null
          dirtyRef.current = true
        }
        if (isolateRef.current) {
          isolateRef.current.lastFade = isolateFade
          isolateRef.current.lastOpen = isolateOpen
        }
      }

      // The route's fade. See ROUTE_FADE_MAX. mapTreatment() combines it with a selection's.
      let routeFrame: RouteOverlayFrame | null = null
      {
        const anim = routeAnimRef.current
        const targetAlpha = anim.visible ? 1 : 0
        // Clamp both ends; a frame can start before the event.
        const p = clamp01((now - anim.phaseStart) / ROUTE_FADE_MS)
        const alpha = anim.alphaFrom + (targetAlpha - anim.alphaFrom) * easeOut(p)
        if (p < 1) dirtyRef.current = true
        anim.lastAlpha = alpha

        // The map's fade, on its own clock. Not for pins alone.
        const scrimAnim = routeScrimAnimRef.current
        const scrimTarget = scrimAnim.visible ? 1 : 0
        const scrimP = clamp01((now - scrimAnim.phaseStart) / ROUTE_FADE_MS)
        const scrim = scrimAnim.alphaFrom + (scrimTarget - scrimAnim.alphaFrom) * easeOut(scrimP)
        if (scrimP < 1) dirtyRef.current = true
        scrimAnim.lastAlpha = scrim

        // Either one is enough to draw.
        if (alpha > 0 || scrim > 0) {
          routeFrame = {
            alpha,
            scrimAlpha: ROUTE_SCRIM_MAX_ALPHA * scrim,
            desaturate: ROUTE_DESATURATE_MAX * scrim,
            fade: ROUTE_FADE_MAX * scrim
          }
        }
      }

      // Wait for the overlay to leave, and for any gesture.
      const pendingFit = pendingFitRef.current
      if (pendingFit && morphReadySignaledRef.current && !gestureActiveRef.current) {
        pendingFitRef.current = null
        const { bbox, hasPolyline } = pendingFit
        const cx = (bbox.minX + bbox.maxX) / 2
        const cy = (bbox.minY + bbox.maxY) / 2
        // What covers the map now.
        const { left: insetL, top: insetT, bottom: insetB } = surfaceInsetRef.current
        // The centre of what is visible. Counts the chip, unlike the clamp. See clampInsetB.
        const centreY = insetT + (viewportSize.h - insetT - insetB) / 2
        let to: Transform
        if (hasPolyline) {
          const w = Math.max(1, bbox.maxX - bbox.minX)
          const h = Math.max(1, bbox.maxY - bbox.minY)
          const availW = Math.max(1, viewportSize.w - insetL - FIT_BOUNDS_PAD_CSS_PX * 2)
          const availH = Math.max(1, viewportSize.h - insetT - insetB - FIT_BOUNDS_PAD_CSS_PX * 2)
          const scale = Math.max(minScale, Math.min(MAX_SCALE, Math.min(availW / w, availH / h)))
          to = clampTransform(
            {
              tx: insetL + (viewportSize.w - insetL) / 2 - cx * scale,
              ty: centreY - cy * scale,
              scale
            },
            viewportSize.w, viewportSize.h, mapW, mapH, minScale,
            insetL, clampInsetRef.current.b, clampInsetRef.current.t
          )
        } else {
          // One pin: just centre it.
          const s = targetRef.current.scale
          to = clampTransform(
            {
              tx: insetL + (viewportSize.w - insetL) / 2 - cx * s,
              ty: centreY - cy * s,
              scale: s
            },
            viewportSize.w, viewportSize.h, mapW, mapH, minScale,
            insetL, clampInsetRef.current.b, clampInsetRef.current.t
          )
        }
        inertiaRef.current = null
        flyToRef.current = {
          from: { ...renderedRef.current },
          to,
          start: now,
          duration: 600
        }
        dirtyRef.current = true
      }

      // One frame more after the last, so it ends flat.
      if (impulsesRef.current.length > 0) {
        impulsesRef.current = stepImpulses(impulsesRef.current, now, dt)
        renderer.setSurfaceImpulses?.(surfaceFrame(impulsesRef.current, now))
        dirtyRef.current = true
      }

      if (dirtyRef.current) {
        // Only made on frames that draw.
        let overlay: SelectionOverlay | null = null
        if (spot) {
          spot.lastFade = spotFade
          spot.lastRing = spotRing
          const pt = spot.point
          const lbl = spot.label
          overlay = {
            ax: pt.ax, ay: pt.ay, bx: pt.bx, by: pt.by, r: pt.r,
            cr: pointCornerRadius(pt),
            color: spot.color,
            fadeAlpha: spotFade,
            // See SelectionOverlay.label.
            label: lbl
              ? {
                  ax: lbl.ax, ay: lbl.ay, bx: lbl.bx, by: lbl.by,
                  r: lbl.r, cr: pointCornerRadius(lbl)
                }
              : null,
            // Zero here only, so the spotlight's own state stays the same. Removes the halo, not the fade.
            ringProgress: pt.noRing ? 0 : spotRing,
            // Not zeroed; a label's hole opens too.
            openProgress: spotOpen
          }
        }
        const dpr = renderDpr(window.devicePixelRatio)
        const r = renderedRef.current
        if (cachedMaxTier === null || cachedTierKind !== renderer.kind) {
          cachedTierKind = renderer.kind
          cachedMaxTier = pickMaxTier(renderer.kind, viewportSize.w)
        }
        const targetTier = pickTier(r.scale, dpr, currentTierRef.current, cachedMaxTier)
        currentTierRef.current = targetTier
        // Clear before drawing; draw() may set it again for a waiting tile.
        dirtyRef.current = false
        const isolateOverlay: LineIsolateOverlay | null = iso && isolateFade > 0
          ? { shapes: iso.shapes, fadeAlpha: isolateFade, openProgress: isolateOpen, closing: isolateClosing ?? undefined }
          : null
        renderer.draw(r, viewportSize.w, viewportSize.h, dpr, targetTier, overlay, routeFrame, isolateOverlay)
        if (import.meta.env.DEV && authorMode) setRenderTick(n => n + 1)

        // Tell the overlay once the map is really drawn, with the right camera. One frame later, so
        // it is on screen.
        if (!morphReadySignaledRef.current && didCenterRef.current && (renderer.isPreviewReady?.() ?? false)) {
          morphReadySignaledRef.current = true
          morph.registerCamera(renderedRef)
          requestAnimationFrame(() => morph.notifyMapReady())
        }
      }

      // Only when it changes.
      const zoomedIn = renderedRef.current.scale > minScale * 1.02
      if (zoomedIn !== isZoomedInRef.current) {
        isZoomedInRef.current = zoomedIn
        setIsZoomedIn(zoomedIn)
      }

      // Park when idle.
      // Name both fades here; dirtyRef is cleared by the draw, so they would stop after one frame.
      const routeRamping = routeAnimRef.current.lastAlpha !== (routeAnimRef.current.visible ? 1 : 0)
        || routeScrimAnimRef.current.lastAlpha !== (routeScrimAnimRef.current.visible ? 1 : 0)
      const animating = flyToRef.current !== null
        || inertiaRef.current !== null
        || (spotlightRef.current !== null && spotlightRef.current.phase !== 'hold')
        || (isolateRef.current !== null && isolateRef.current.phase !== 'hold')
        || routeRamping
        || impulsesRef.current.length > 0
      if (animating || moved || dirtyRef.current) {
        schedule()
      } else {
        // The time spent parked is not a stall.
        lastFrameTimeRef.current = 0
      }
    }
    wakeRef.current = schedule
    schedule()
    return () => {
      stopped = true
      wakeRef.current = () => {}
      cancelAnimationFrame(rafRef.current)
    }
  }, [viewportSize.w, viewportSize.h, mapW, mapH, minScale, authorMode, recovery, morph])

  const updateTransform = (next: Transform) => {
    targetRef.current = clampTransform(next, viewportSize.w, viewportSize.h, mapW, mapH, minScale, clampInsetL, clampInsetB, clampInsetT)
    markDirty()
  }

  const zoomAt = (clientX: number, clientY: number, factor: number) => {
    const t = transformRef.current
    const rect = getViewportRect()
    if (!rect) return
    const px = clientX - rect.left
    const py = clientY - rect.top
    // Clamp the scale first, or the anchor is off.
    const newScale = Math.max(minScale, Math.min(MAX_SCALE, t.scale * factor))
    // Keep the point under the cursor.
    const worldX = (px - t.tx) / t.scale
    const worldY = (py - t.ty) / t.scale
    const tx = px - worldX * newScale
    const ty = py - worldY * newScale
    updateTransform({ tx, ty, scale: newScale })
  }

  /** Fly from where the map is drawn now. */
  const flyTo = (to: Transform, duration: number) => {
    inertiaRef.current = null
    flyToRef.current = {
      from: { ...renderedRef.current },
      to,
      start: performance.now(),
      duration
    }
    markDirty()
  }

  // Move the camera back in range when a band goes. One effect for both, or two flights clash.
  // Skipped when nothing changes.
  const prevClampInsetRef = useRef({ l: clampInsetL, b: clampInsetB })
  useEffect(() => {
    const prev = prevClampInsetRef.current
    const changedL = prev.l !== clampInsetL
    prevClampInsetRef.current = { l: clampInsetL, b: clampInsetB }
    if (!changedL && prev.b === clampInsetB) return
    if (!viewportSize.w || !viewportSize.h || !mapW || !mapH) return
    if (gestureActiveRef.current) return

    const target = targetRef.current
    const settled = clampTransform(
      target, viewportSize.w, viewportSize.h, mapW, mapH, minScale, clampInsetL, clampInsetB, clampInsetT
    )
    if (settled.tx === target.tx && settled.ty === target.ty && settled.scale === target.scale) return
    targetRef.current = settled
    // The one that moves sets the time; the pane wins.
    const settleMs = changedL ? SIDE_PANE_SETTLE_MS : SHEET_SETTLE_MS
    flyTo(settled, prefersReducedMotion ? 0 : settleMs)
  })

  // Centre a pill in the free area. Assume the surface is open; the state comes one commit later.
  /** `floatingHeader`: stay below it too. `focusScale`: zoom in to at least this. */
  const flyToPoint = (p: Point, { floatingHeader = false, focusScale = 0 }: { floatingHeader?: boolean, focusScale?: number } = {}) => {
    const cx = (p.ax + p.bx) / 2
    const cy = (p.ay + p.by) / 2
    const s = Math.min(MAX_SCALE, Math.max(targetRef.current.scale, focusScale))
    const { left: paneEdge, bottom: peekPx, top: headerPx } = surfaceInset({
      isDesktop,
      surfaceOpen: true,
      hasPair: false,
      viewportH: viewportSize.h,
      panePx: SIDE_PANE_OCCUPIED_PX,
      peekFraction: PEEK_FRACTION,
      chipPx: CHIP_CLEARANCE_PX,
      headerPx: floatingHeader && !isDesktop ? (floatingHeaderPx || FLOATING_HEADER_FALLBACK_PX) : 0,
      dockPx: floatingHeader && !isDesktop ? DOCK_RESERVE_PX : 0
    })
    const to = clampTransform(
      {
        tx: paneEdge + (viewportSize.w - paneEdge) / 2 - cx * s,
        ty: headerPx + (viewportSize.h - headerPx - peekPx) / 2 - cy * s,
        scale: s
      },
      // The clamp knows both bands. `peekPx` leaves out the chip.
      viewportSize.w, viewportSize.h, mapW, mapH, minScale, paneEdge, peekPx, headerPx
    )
    flyTo(to, FLY_POINT_MS)
  }

  // Fly again when the header's height differs from the last one's. By height only.
  const flyToPointRef = useRef(flyToPoint)
  useEffect(() => {
    flyToPointRef.current = flyToPoint
  })
  useEffect(() => {
    if (!floatingHeaderOpen || openLineKey) return
    const point = spotlightRef.current?.point
    if (point && spotlightRef.current?.phase !== 'out') flyToPointRef.current(point, { floatingHeader: true })
  }, [floatingHeaderPx])

  // Show one line, or switch. False without geometry; then leave the map alone.
  /** `ownSheet: false` when the deck shows the card. */
  const beginIsolate = (key: string, { ownSheet = true }: { ownSheet?: boolean } = {}): boolean => {
    const line = findLine(linesManifest, key)
    if (!line) return false
    const shapes = lineCutShapes(line, workingPoints, labelPointsManifest?.points ?? [])
    if (shapes.length === 0) return false
    // Clear here, so no isolate inherits an old one. handleIsolateLine sets it after.
    setIsolateOrigin(null)
    // From the spotlight's fade too, or the map brightens.
    const prevFade = seedFadeFrom(isolateRef.current?.lastFade, spotlightRef.current?.lastFade)
    // Hand the old line over, so they cross. Only for a different line.
    const previous = isolateRef.current
    const closing = previous && previous.key !== key && previous.lastOpen > 0
      ? { shapes: previous.shapes, from: previous.lastOpen }
      : null
    isolateRef.current = {
      key,
      shapes,
      phase: 'in',
      phaseStart: performance.now(),
      fadeFrom: prevFade,
      openFrom: 0,
      lastFade: prevFade,
      lastOpen: 0,
      closing
    }
    markDirty()
    // Closes whatever was open.
    if (ownSheet) openDetailSurface({ kind: 'line', lineKey: key })
    return true
  }

  const endIsolate = () => {
    // The sheet closes itself and clears openLineKey.
    setLineCloseSignal(n => n + 1)
    const iso = isolateRef.current
    if (!iso || iso.phase === 'out') return
    iso.phase = 'out'
    iso.phaseStart = performance.now()
    iso.fadeFrom = iso.lastFade
    iso.openFrom = iso.lastOpen
    markDirty()
  }

  /** Start or move the spotlight. Fades from what is drawn, an isolate too; the ring always replays. */
  const beginSpotlight = (point: Point, color: [number, number, number]) => {
    const prevFade = seedFadeFrom(spotlightRef.current?.lastFade, isolateRef.current?.lastFade)
    spotlightRef.current = {
      point,
      // The name to clear. Once, not per frame. Null for hubs and unnamed points.
      label: markerLabelPoint(point, hitPoints),
      color,
      phase: 'in',
      phaseStart: performance.now(),
      fadeFrom: prevFade,
      ringFrom: 0,
      lastFade: prevFade,
      lastRing: 0
    }
    markDirty()
  }

  /** Open a station from the search, like a tap. Without a marker, no flight. */
  const openStationFromSearch = (stationId: string) => {
    const dash = stationId.indexOf('-')
    if (dash <= 0) return
    const directionalHub = directionalHubByStation.get(stationId)
    openDetailSurface(directionalHub
      ? { kind: 'hub', hubSlug: directionalHub, memberId: stationId }
      : { kind: 'station', station: { operator: stationId.slice(0, dash), code: stationId.slice(dash + 1) } })
    haptic()
    const points = hitPointsRef.current
    const marker = points.find(p => p.id === stationId) ?? points.find(p => pointStationId(p) === stationId)
    if (!marker) return
    beginSpotlight(marker, SPOTLIGHT_NEUTRAL_COLOR)
    flyToPoint(marker, { floatingHeader: true, focusScale: SEARCH_FOCUS_SCALE })
  }

  /** From the console. False when the map can't show it. */
  const openPlace = (place: Place): boolean => {
    if (place.kind === 'line') {
      if (!beginIsolate(place.key)) return false
      const [minX, minY, maxX, maxY] = findLine(linesManifest, place.key)!.bbox
      pendingFitRef.current = { bbox: { minX, minY, maxX, maxY }, hasPolyline: true }
      return true
    }
    if (place.kind === 'station') {
      openStationFromSearch(place.id)
      return true
    }
    if (place.kind === 'route') {
      setPickingEndpoint(null)
      setRailMorph(null)
      setRoutePair({ fromId: place.pair.from, toId: place.pair.to })
      syncRouteUrl(place.pair.from, place.pair.to)
      openFareSheet('full')
      haptic()
      return true
    }
    openDetailSurface({ kind: 'hub', hubSlug: place.slug })
    haptic()
    // A hub without its own point uses a member's.
    const members = new Set(hubs?.data?.find(hub => hub.slug === place.slug)?.members.map(member => member.id))
    const points = hitPointsRef.current
    const marker = points.find(p => hubSlugById.get(p.id) === place.slug) ?? points.find(p => members.has(pointStationId(p)))
    if (marker) {
      beginSpotlight(marker, hubColorById.get(marker.id) ?? SPOTLIGHT_NEUTRAL_COLOR)
      flyToPoint(marker, { floatingHeader: true, focusScale: SEARCH_FOCUS_SCALE })
    }
    return true
  }
  const openPlaceRef = useRef(openPlace)
  useEffect(() => {
    openPlaceRef.current = openPlace
  })
  useEffect(() => {
    const onPlace = (event: Event) => {
      if (openPlaceRef.current((event as CustomEvent<Place>).detail)) event.preventDefault()
    }
    window.addEventListener(OPEN_PLACE_EVENT, onPlace)
    return () => window.removeEventListener(OPEN_PLACE_EVENT, onPlace)
  }, [])

  const doubleTapZoom = (clientX: number, clientY: number) => {
    const t = targetRef.current
    let to: Transform
    if (t.scale >= MAX_SCALE * 0.98) {
      // At the largest, zoom back out.
      to = clampTransform({ tx: 0, ty: 0, scale: minScale }, viewportSize.w, viewportSize.h, mapW, mapH, minScale, clampInsetL, clampInsetB, clampInsetT)
    } else {
      // Zoom 2x toward the tap.
      const rect = getViewportRect()!
      const px = clientX - rect.left
      const py = clientY - rect.top
      const nextScale = Math.min(MAX_SCALE, t.scale * 2)
      const worldX = (px - t.tx) / t.scale
      const worldY = (py - t.ty) / t.scale
      to = clampTransform(
        { tx: px - worldX * nextScale, ty: py - worldY * nextScale, scale: nextScale },
        viewportSize.w, viewportSize.h, mapW, mapH, minScale, clampInsetL, clampInsetB, clampInsetT
      )
    }
    haptic()
    flyTo(to, FLY_ZOOM_STEP_MS)
  }

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture(e.pointerId)
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    tapTrackRef.current.set(e.pointerId, {
      startX: e.clientX,
      startY: e.clientY,
      maxDist: 0,
      pointerType: e.pointerType
    })
    velocitySamplesRef.current.set(e.pointerId, [{ t: e.timeStamp, x: e.clientX, y: e.clientY }])
    // Stop everything, and continue from what is drawn.
    inertiaRef.current = null
    flyToRef.current = null
    // A waiting fit loses too.
    pendingFitRef.current = null
    targetRef.current = renderedRef.current
    gestureActiveRef.current = true
    if (pointersRef.current.size === 1) startPress(e)
    else releaseAllPresses()
    if (pointersRef.current.size === 2) {
      const it = pointersRef.current.values()
      const a = it.next().value!
      const b = it.next().value!
      const dist = Math.hypot(b.x - a.x, b.y - a.y)
      pinchStartRef.current = {
        dist,
        scale: transformRef.current.scale,
        centerX: (a.x + b.x) / 2,
        centerY: (a.y + b.y) / 2
      }
    }
  }

  const surfaceFeedback = () => !prefersReducedMotion && !!rendererRef.current?.setSurfaceImpulses

  /** Press on touch down. The tap is still handled on release. */
  const startPress = (e: React.PointerEvent) => {
    if (!surfaceFeedback() || (import.meta.env.DEV && authorMode)) return
    const rect = getViewportRect()
    const points = hitPointsRef.current
    if (!rect || points.length === 0) return
    const { x: worldX, y: worldY } = clientToWorld(e.clientX, e.clientY)
    const t = transformRef.current
    const slopWorld = (e.pointerType === 'touch' ? TOUCH_HIT_SLOP_CSS_PX : 0) / t.scale
    const hit = hitTest(worldX, worldY, points, slopWorld)
    if (!hit) return
    const { point } = hit
    const id = rippleIdRef.current++
    const halfExtent = Math.min(Math.hypot(point.bx - point.ax, point.by - point.ay) / 2 + point.r, point.r * 2) * t.scale
    impulsesRef.current = [...impulsesRef.current, {
      kind: 'press',
      id,
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      radius: pressRadius(halfExtent),
      released: false,
      depth: 0,
      velocity: 0
    }]
    pressByPointerRef.current.set(e.pointerId, id)
    markDirty()
  }

  /** True when there was a press. */
  const releasePress = (pointerId: number): boolean => {
    const id = pressByPointerRef.current.get(pointerId)
    if (id === undefined) return false
    pressByPointerRef.current.delete(pointerId)
    impulsesRef.current = impulsesRef.current.map(i => i.kind === 'press' && i.id === id ? { ...i, released: true } : i)
    markDirty()
    return true
  }

  const releaseAllPresses = () => {
    for (const pointerId of [...pressByPointerRef.current.keys()]) releasePress(pointerId)
  }

  const onPointerMove = (e: React.PointerEvent) => {
    const prev = pointersRef.current.get(e.pointerId)
    if (!prev) return
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })

    const tap = tapTrackRef.current.get(e.pointerId)
    if (tap) {
      const d = Math.hypot(e.clientX - tap.startX, e.clientY - tap.startY)
      if (d > tap.maxDist) tap.maxDist = d
      // Now a drag: hide the chrome and release the press.
      if (d > TAP_MOVEMENT_THRESHOLD_CSS_PX) {
        setChromeVisible(false)
        releasePress(e.pointerId)
      }
    }

    const samples = velocitySamplesRef.current.get(e.pointerId)
    if (samples) {
      samples.push({ t: e.timeStamp, x: e.clientX, y: e.clientY })
      const cutoff = e.timeStamp - VELOCITY_SAMPLE_WINDOW_MS
      while (samples.length > 2 && samples[0].t < cutoff) samples.shift()
    }

    if (pointersRef.current.size === 1) {
      const t = transformRef.current
      const dx = e.clientX - prev.x
      const dy = e.clientY - prev.y
      updateTransform({ tx: t.tx + dx, ty: t.ty + dy, scale: t.scale })
    } else if (pointersRef.current.size === 2 && pinchStartRef.current) {
      const it = pointersRef.current.values()
      const a = it.next().value!
      const b = it.next().value!
      const dist = Math.hypot(b.x - a.x, b.y - a.y)
      const factor = dist / pinchStartRef.current.dist
      const targetScale = pinchStartRef.current.scale * factor
      zoomAt(
        pinchStartRef.current.centerX,
        pinchStartRef.current.centerY,
        targetScale / transformRef.current.scale
      )
    }
  }

  const clientToWorld = (clientX: number, clientY: number) => {
    const rect = getViewportRect()!
    const px = clientX - rect.left
    const py = clientY - rect.top
    const t = transformRef.current
    return { x: (px - t.tx) / t.scale, y: (py - t.ty) / t.scale }
  }

  /** True for empty space, for double taps. */
  const tryHitTest = (clientX: number, clientY: number, pointerType: string, shift: boolean): boolean => {
    setAttributionOpen(false)
    const { x: worldX, y: worldY } = clientToWorld(clientX, clientY)
    const t = transformRef.current
    const slopCss = pointerType === 'touch' ? TOUCH_HIT_SLOP_CSS_PX : 0
    const slopWorld = slopCss / t.scale

    if (import.meta.env.DEV && authorMode) {
      handleAuthorTap({
        worldX,
        worldY,
        slopWorld,
        shift,
        pointsRef: hitPointsRef,
        editingId,
        setWorkingPoints,
        setEditingId,
        defaultR: 22
      })
      return false
    }

    const points = hitPointsRef.current
    const hit = points.length > 0 ? hitTest(worldX, worldY, points, slopWorld) : null
    if (hit) {
      if (hit.kind === 'hub') {
        // While picking, a hub does nothing.
        if (pickingOrigin) return false
        // `HUB-…` to its slug.
        const slug = hubSlugById.get(hit.point.id)
        if (slug) {
          openDetailSurface({ kind: 'hub', hubSlug: slug })
          haptic()
          beginSpotlight(hit.point, hubColorById.get(hit.point.id) ?? SPOTLIGHT_NEUTRAL_COLOR)
          flyToPoint(hit.point, { floatingHeader: true })
        } else {
          console.warn('Unknown hub point id:', hit.point.id)
        }
      } else {
        // Stations and labels alike. Use pointStationId, then split at the first hyphen.
        const stationId = pointStationId(hit.point)
        const dash = stationId.indexOf('-')
        if (dash > 0) {
          const operator = stationId.slice(0, dash)
          const code = stationId.slice(dash + 1)
          if (pickingEndpoint) {
            // Not the other end's station, nor an unserved one.
            const otherId = pickingEndpoint === 'from' ? routePair.toId : routePair.fromId
            if (stationId === otherId || getUnservedStation(operator, code)) return false
            haptic()
            setRouteEndpoint(pickingEndpoint, stationId)
            // The OTW card is the answer.
            setPickingEndpoint(null)
            openFareSheet('peek')
            // No sheet or spotlight; the route moves the camera.
            return false
          }
          const directionalHub = directionalHubByStation.get(stationId)
          openDetailSurface(directionalHub
            ? { kind: 'hub', hubSlug: directionalHub, memberId: stationId }
            : { kind: 'station', station: { operator, code } })
          haptic()
          // The marker, not the label, which can be far away.
          const anchor = hit.kind === 'label' ? labelAnchorPoint(hit.point, points) : hit.point
          // Neutral until the station loads.
          beginSpotlight(anchor, SPOTLIGHT_NEUTRAL_COLOR)
          flyToPoint(anchor, { floatingHeader: true })
        } else {
          console.warn('Unrecognized point id format:', hit.point.id)
        }
      }
      return false
    }
    // Then try the lines' strokes. Several lines open a chooser.
    if (linesManifest) {
      const near = linesNear(linesManifest, worldX, worldY, slopWorld)
      if (near.length === 1) {
        if (beginIsolate(near[0])) {
          haptic()
          setLineChoices(null)
          return false
        }
      } else if (near.length > 1) {
        haptic()
        setLineChoices(near)
        return false
      }
    }
    // Dismiss the line, else toggle the chrome.
    if (isolateRef.current && isolateRef.current.phase !== 'out') {
      endIsolate()
      setLineChoices(null)
      return true
    }
    setChromeVisible(v => !v)
    return true
  }

  const endPointer = (e: React.PointerEvent) => {
    const tap = tapTrackRef.current.get(e.pointerId)
    tapTrackRef.current.delete(e.pointerId)
    const samples = velocitySamplesRef.current.get(e.pointerId)
    velocitySamplesRef.current.delete(e.pointerId)
    const wasDrag = !!(tap && tap.maxDist > TAP_MOVEMENT_THRESHOLD_CSS_PX)
    const wasPinching = pinchStartRef.current !== null
    pointersRef.current.delete(e.pointerId)
    const hadPress = releasePress(e.pointerId)

    // Only a clean tap.
    if (
      e.type === 'pointerup'
      && tap
      && tap.maxDist <= TAP_MOVEMENT_THRESHOLD_CSS_PX
      && !wasPinching
    ) {
      // A point was pressed already; empty space ripples.
      const rect = getViewportRect()
      if (rect && !hadPress) {
        const id = rippleIdRef.current++
        const x = e.clientX - rect.left
        const y = e.clientY - rect.top
        if (surfaceFeedback()) {
          impulsesRef.current = [...impulsesRef.current, { kind: 'ripple', id, x, y, start: performance.now() }]
          markDirty()
        } else {
          setRipples(rs => [...rs.slice(-3), { id, x, y }])
        }
      }

      // The first tap acts at once; a second zooms. Empty space only.
      const prevTap = lastTapRef.current
      const isDoubleTap = !authorMode
        && prevTap !== null
        && e.timeStamp - prevTap.t < DOUBLE_TAP_MS
        && Math.hypot(e.clientX - prevTap.x, e.clientY - prevTap.y) < DOUBLE_TAP_RADIUS_CSS_PX
      if (isDoubleTap) {
        lastTapRef.current = null
        if (prevTap.wasEmpty) {
          // Undo the first tap's toggle.
          setChromeVisible(v => !v)
          doubleTapZoom(e.clientX, e.clientY)
        }
      } else {
        const wasEmpty = tryHitTest(e.clientX, e.clientY, tap.pointerType, e.shiftKey)
        lastTapRef.current = { t: e.timeStamp, x: e.clientX, y: e.clientY, wasEmpty }
      }
    }

    if (pointersRef.current.size < 2) {
      pinchStartRef.current = null
    }

    // Fling when the last finger lifts.
    if (pointersRef.current.size === 0) {
      gestureActiveRef.current = false
      if (wasDrag && !wasPinching && samples && samples.length >= 2 && e.type === 'pointerup') {
        const last = samples[samples.length - 1]
        const first = samples[0]
        const dt = last.t - first.t
        if (dt > 0) {
          inertiaRef.current = {
            vx: (last.x - first.x) / dt,
            vy: (last.y - first.y) / dt
          }
          markDirty()
        }
      }
    }
  }

  // Native listener, since React's is passive.
  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const handler = (ev: WheelEvent) => {
      ev.preventDefault()
      // Zooming by hand cancels a flight.
      flyToRef.current = null
      const factor = Math.exp(-ev.deltaY * WHEEL_ZOOM_INTENSITY)
      zoomAt(ev.clientX, ev.clientY, factor)
      setChromeVisible(false)
    }
    el.addEventListener('wheel', handler, { passive: false })
    return () => el.removeEventListener('wheel', handler)
  }, [manifest, minScale, viewportSize.w, viewportSize.h, mapW, mapH])

  // Full-screen states on the app's background, so nothing flashes. Not <EmptyState>, which is a
  // block in a page.
  if (error) {
    return (
      <main className="w-screen h-screen flex items-center justify-center flex-col p-4 bg-canvas" aria-live="polite">
        <p className="text-center text-lg font-semibold text-slate-800">Gagal memuat peta integrasi</p>
        <p className="mt-1 text-center text-sm text-slate-600">
          Periksa koneksimu, lalu coba lagi
        </p>
        <button
          type="button"
          onClick={() => { void mutateManifest() }}
          className="mt-6 bg-brand text-white font-bold px-6 py-2 rounded-xl cursor-pointer"
        >
          Coba Lagi
        </button>
        <MapHomeEscape />
      </main>
    )
  }

  if (!manifest) {
    // The preview, not a spinner. `fixed inset-0` matches the main below.
    return (
      <main className="fixed inset-0 overflow-hidden bg-map-paper" aria-live="assertive">
        <MapPreviewBackdrop />
        <div className="absolute bottom-8 left-1/2 -translate-x-1/2 rounded-full bg-ground/90 backdrop-blur shadow-lg p-2.5">
          <div className="rounded-full border-3 border-slate-600 border-t-transparent w-6 h-6 animate-spin" aria-label="Memuat peta..." />
        </div>
        <MapAsideCover />
      </main>
    )
  }

  return (
    // Never make this a stacking context (transform, filter, opacity, isolate). The surfaces would
    // sit under the overlay.
    <RailYieldedContext value={paneAtTop}>
      <main className="fixed inset-0 bg-white overflow-hidden">
        <div
          ref={viewportRef}
          className="absolute inset-0 touch-none select-none"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endPointer}
          onPointerCancel={endPointer}
          onPointerLeave={endPointer}
          role="img"
          aria-label="Peta integrasi transportasi umum Jakarta"
        >
          {/* Keyed, since a lost canvas can't be used again. */}
          <canvas key={contextEpoch} ref={canvasRef} className="absolute inset-0 w-full h-full" />
          {ripples.map(r => (
            <span
              key={r.id}
              className="map-ripple"
              style={{ left: r.x, top: r.y }}
              onAnimationEnd={() => setRipples(rs => rs.filter(x => x.id !== r.id))}
              aria-hidden
            />
          ))}
        </div>
        <MapAsideCover withChrome />

        {glDebugEnabled && <MapGlDebugPanel api={glDebugApi} />}

        {/* Gave up, so cover the broken canvas. */}
        {recoveryState === 'fatal' && (
          <div
            role="alert"
            className="absolute inset-0 z-detail-surface bg-canvas flex flex-col items-center justify-center p-4"
          >
            <p className="text-center text-lg font-semibold text-slate-800">Peta terputus</p>
            <p className="mt-1 text-center text-sm text-slate-600">
              Perangkat kehabisan memori grafis. Tutup aplikasi lain, lalu coba lagi
            </p>
            <button
              type="button"
              onClick={() => {
                recovery.reset()
                recovery.notifyLost()
              }}
              className="mt-6 bg-brand text-white font-bold px-6 py-2 rounded-xl cursor-pointer"
            >
              Muat ulang peta
            </button>
            <MapHomeEscape />
          </div>
        )}

        {/* The title pill, phones only. Hides during a gesture; the buttons never do. The fade is on another element, since the entrance outranks it. */}
        {!isDesktop && (
          <div
            className={clsx(
              chromeExiting && 'map-chrome-exit', 'map-chrome-enter absolute top-4 left-4 z-map-chrome max-w-[calc(100%-8rem)]',
              (!pillVisible || floatingHeaderOpen) && 'pointer-events-none'
            )}
            style={{ ...chromeEnter(0) }}
          >
            <h1
              className={clsx(
                'rounded-full bg-ground/90 backdrop-blur shadow-lg px-4 py-2.5 font-bold text-base text-slate-800 truncate transition-opacity duration-200',
                // The floating header names it already.
                pillVisible && !floatingHeaderOpen ? 'opacity-100' : 'opacity-0'
              )}
            >
              Peta Integrasi
            </h1>
          </div>
        )}

        {/* The desktop rail, as wide as the pane. Never hides on a pan. */}
        {isDesktop && (
          <div
            ref={railColumnRef}
            className={clsx(chromeExiting && 'map-chrome-exit', 'map-chrome-enter absolute top-3 left-4 w-108 flex flex-col', railSearching ? 'z-map-search' : 'z-map-chrome')}
            style={{ ...chromeEnter(0) }}
          >
            {/* The fade is here; the entrance outranks a class on the column. */}
            <div
              inert={railYields}
              className={clsx(
                'flex flex-col',
                // While morphing, the rest dissolves. Coming back, wait for the box.
                railMorph ? clsx('transition-opacity duration-90 ease-linear', !railYields && 'delay-80') : 'transition-[opacity,translate] duration-240 ease-ios-spring',
                railYields ? (railMorph ? 'opacity-0' : 'opacity-0 -translate-y-2') : 'opacity-100'
              )}
            >
              {/* Above the trip card, which slides up behind it. */}
              <div className="relative z-10">
                <MapRailPill
                  onOtw={(bar) => {
                    haptic()
                    railMorphElRef.current = bar
                    setRailMorph('bar')
                    openFareSheet('full')
                  }}
                  barHidden={railMorph === 'bar'}
                  onSearchStation={openStationFromSearch}
                  onSearchingChange={setRailSearching}
                  stations={fareQuery.pickableStations}
                />
              </div>
              {/* The drawn route, while no card is open. */}
              {routePair.fromId && routePair.toId && !pickingEndpoint && !railSearching && (
                <MapFareChip
                  docked="desktop"
                  endpoints={railEndpoints}
                  journey={activeJourney}
                  hasError={!!fareError}
                  isLoading={fareLoading}
                  onOpen={(_, chip) => {
                    haptic()
                    railMorphElRef.current = chip
                    setRailMorph(chip ? 'chip' : null)
                    openFareSheet('full')
                  }}
                  ghosted={railMorph === 'chip'}
                  onClear={clearRoute}
                />
              )}
              {/* The route's legs. Hidden while an end is armed, kept through a refetch. */}
            </div>
          </div>
        )}

        {/* The name, for desktop. Never takes a drag. */}
        {isDesktop && (
          <div
            className={clsx(chromeExiting && 'map-chrome-exit', 'map-chrome-enter absolute bottom-5 left-1/2 -translate-x-1/2 z-map-chrome pointer-events-none')}
            style={{ ...chromeEnter(4) }}
          >
            <Wordmark className="h-4 w-auto opacity-60" still />
          </div>
        )}

        {/* Always shown while picking, so there is a way out. */}
        {pickingEndpoint && (
          <div className={clsx(chromeExiting && 'map-chrome-exit', 'map-chrome-enter absolute inset-x-4 top-16 z-map-chrome flex justify-center pointer-events-none')}>
            <div className="pointer-events-auto rounded-full bg-ground/90 backdrop-blur shadow-lg pl-4 pr-1.5 py-1.5 flex items-center gap-2">
              <span className="font-bold text-sm text-slate-800 truncate">
                {pickingEndpoint === 'from' ? 'Pilih stasiun keberangkatan' : 'Pilih stasiun tujuan'}
              </span>
              <button
                type="button"
                // Only cancels picking; the other end stays.
                onClick={() => setPickingEndpoint(null)}
                aria-label="Batalkan pemilihan stasiun"
                className="rounded-full w-8 h-8 flex items-center justify-center hover:bg-slate-100 cursor-pointer"
              >
                <XIcon weight="bold" className="w-4 h-4 text-slate-700" />
              </button>
            </div>
          </div>
        )}

        {/* The entrance is on a wrapper, or it fights the button's transitions. */}
        {/* Lite has nothing to go back to. */}
        {!IS_LITE && (
          <div
            className={clsx(chromeExiting && 'map-chrome-exit', 'map-chrome-enter absolute top-4 right-4 z-map-chrome', floatingHeaderOpen && 'pointer-events-none')}
            style={{ ...chromeEnter(1) }}
          >
            {/* Hidden under a floating header, which has its own X. Fade the button, not the wrapper. */}
            <button
              type="button"
              onClick={handleBackButton}
              data-map-close
              aria-label="Tutup halaman peta"
              tabIndex={floatingHeaderOpen ? -1 : undefined}
              className={clsx(MAP_BUTTON_CLASS, 'transition-opacity duration-200', floatingHeaderOpen ? 'opacity-0' : 'opacity-100')}
            >
              <XIcon weight="bold" className="w-5 h-5 text-slate-700" />
            </button>
          </div>
        )}

        {/* Phones: close top right, recentre and info bottom right, OTW or the chip at the bottom. Desktop: the rail on the left, the wordmark bottom centre. */}
        <div
          ref={isDesktop ? undefined : cornerRef}
          data-connected={isDesktop ? 'column' : ''}
          className={clsx(
            chromeExiting && 'map-chrome-exit',
            'map-chrome-enter absolute bottom-4 right-4 z-map-chrome flex gap-0.75',
            isDesktop && 'flex-col',
            // Only the buttons take taps.
            'pointer-events-none',
            !cornerKnocked && '*:pointer-events-auto'
          )}
          style={{ ...chromeEnter(2), ...cornerLift, ...cornerKnock }}
        >
          <button
            type="button"
            onClick={() => {
              haptic()
              flyTo(
                clampTransform({ tx: 0, ty: 0, scale: minScale }, viewportSize.w, viewportSize.h, mapW, mapH, minScale, clampInsetL, clampInsetB, clampInsetT),
                FLY_POINT_MS
              )
            }}
            aria-label="Kembali ke tampilan penuh"
            // Nothing to go back to. See app.css.
            inert={!isZoomedIn}
            className={clsx(MAP_GROUP_BUTTON_CLASS, !isZoomedIn && 'opacity-0')}
            style={{ transitionProperty: 'border-radius, opacity' }}
          >
            <CornersInIcon weight="bold" className="w-5 h-5 text-slate-700" />
          </button>
          <button
            type="button"
            onClick={() => setAttributionOpen(o => !o)}
            aria-label="Lihat atribusi peta"
            aria-expanded={attributionOpen}
            className={MAP_GROUP_BUTTON_CLASS}
          >
            <InfoIcon weight="bold" className="w-5 h-5 text-slate-700" />
          </button>
        </div>

        {/* The main action, so in the accent colour. The same OTW as a station's. Hidden once a pair is drawn. */}
        {!isDesktop && !(routePair.fromId && routePair.toId) && (
          <div
            ref={pillWrapRef}
            // Only the pill takes taps, or this blocks the row's first button.
            className={clsx(chromeExiting && 'map-chrome-exit', 'map-chrome-enter absolute bottom-4 left-4 pointer-events-none', !riding && 'z-map-chrome')}
            style={{
              ...chromeEnter(3),
              // Above the sheet while riding. `translate` doesn't clash with the entrance.
              ...(riding ? { zIndex: 'calc(var(--z-index-detail-surface) + 1)' } : {})
            }}
          >
            <RoutePill
              otw={dockActive}
              hidden={otwOpen}
              onClick={() => {
                haptic()
                if (dockActive) {
                // The station's choices open in the dock.
                  setOtwOpen(true)
                  return
                }
                // Cancel picking, or the next tap surprises.
                setPickingEndpoint(null)
                // Peek, so the map shows.
                openFareSheet('peek')
              }}
            />
          </div>
        )}

        {lineChoices && lineChoices.length > 0 && (
          <div
            role="dialog"
            aria-label="Pilih lin"
            className="map-popover-enter absolute bottom-24 left-1/2 -translate-x-1/2 z-map-chrome bg-ground rounded-xl shadow-xl border border-slate-200 p-3 max-w-xs"
            onPointerDown={e => e.stopPropagation()}
          >
            <div className="text-xs text-slate-600 mb-2">Ada beberapa lin di sini</div>
            <ul className="flex flex-row gap-2 flex-wrap">
              {lineChoices.map((key) => {
                const line = findLine(linesManifest, key)
                if (!line) return null
                return (
                  <li key={key}>
                    <button
                      type="button"
                      className="flex flex-row items-center gap-2 px-3 py-2 rounded-lg bg-slate-100 font-semibold text-sm"
                      onClick={() => {
                        haptic()
                        beginIsolate(key)
                        setLineChoices(null)
                      }}
                    >
                      <LineRoundel
                        size="SM"
                        code={line.code}
                        color={line.color as `#${string}`}
                        operator={line.operator}
                      />
                      <span>{line.name.replace(/^Lin /, '')}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        )}

        {attributionOpen && (
          <div
            role="dialog"
            aria-label="Atribusi peta"
            className="map-popover-enter absolute bottom-16 right-4 z-map-chrome bg-ground rounded-xl shadow-xl border border-slate-200 p-4 max-w-xs text-sm text-slate-700 origin-bottom-right"
            onPointerDown={e => e.stopPropagation()}
          >
            <div className="font-semibold mb-1">Peta Integrasi Jakarta</div>
            <div className="text-xs text-slate-600">
              © Forum Diskusi Transportasi Jakarta (FDTJ)
            </div>
            <div className="text-xs text-slate-600 mt-1">
              Versi
              {' '}
              {manifest.version}
            </div>
          </div>
        )}

        {authorMode && (
          <AuthorOverlay
            viewportRef={viewportRef}
            points={workingPoints}
            editingId={editingId}
            rendered={renderedRef.current}
            onChange={setWorkingPoints}
            onSetEditingId={setEditingId}
            onExport={() => {
              const json = JSON.stringify({ version: manifest.version, points: workingPoints }, null, 2)
              const blob = new Blob([json], { type: 'application/json' })
              const url = URL.createObjectURL(blob)
              const a = document.createElement('a')
              a.href = url
              a.download = 'points.json'
              a.click()
              URL.revokeObjectURL(url)
            }}
            onClear={() => {
              if (window.confirm('Clear all points? This cannot be undone (Export first if you want a backup).')) {
                setWorkingPoints([])
                setEditingId(null)
              }
            }}
          />
        )}

        {/* Below the close button. Dev only. */}
        {debugTrace && (
          <div className="absolute top-16 right-4 z-map-chrome bg-ground/95 backdrop-blur rounded-lg shadow-lg px-3 py-2 flex flex-col gap-2 text-sm max-w-[16rem]">
            <div className="flex items-center gap-2 whitespace-nowrap">
              <span className="font-mono text-slate-700">trace</span>
              <button
                type="button"
                onClick={() => setSurfaceVisible(v => !v)}
                className="px-3 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700"
              >
                {surfaceVisible ? 'Surface: on' : 'Surface: off'}
              </button>
              {/* Hide or show everything, both groups. */}
              <button
                type="button"
                onClick={() => {
                  if (traceAllHidden) {
                    setTraceHiddenLines(new Set())
                    setTraceHiddenTjColors(new Set())
                  } else {
                    setTraceHiddenLines(new Set(linesManifest?.lines.map(line => line.key) ?? []))
                    setTraceHiddenTjColors(new Set(traceTjColors))
                  }
                }}
                className="px-3 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700"
              >
                {traceAllHidden ? 'Show all' : 'Hide all'}
              </button>
            </div>
            {/* One chip per line. Hidden lines aren't drawn at all. */}
            {linesManifest && linesManifest.lines.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {linesManifest.lines.map((line) => {
                  const hidden = traceHiddenLines.has(line.key)
                  return (
                    <button
                      key={line.key}
                      type="button"
                      // Name the drawn colour when it differs.
                      title={line.inkColor ? `${line.name} — drawn ${line.inkColor}` : line.name}
                      onClick={() => setTraceHiddenLines((prev) => {
                        const next = new Set(prev)
                        if (next.has(line.key)) next.delete(line.key)
                        else next.add(line.key)
                        return next
                      })}
                      className={clsx(
                        'px-2 py-1 rounded font-mono text-xs border',
                        hidden ? 'border-slate-200 text-slate-400 bg-ground' : 'border-transparent text-white'
                      )}
                      style={hidden
                        ? undefined
                        : {
                            backgroundColor: line.color,
                            // And outline the chip with it.
                            boxShadow: line.inkColor ? `0 0 0 2px ${line.inkColor}` : undefined
                          }}
                    >
                      {line.code}
                    </button>
                  )
                })}
              </div>
            )}
            {/* Colours only. See traceHiddenTjColors. */}
            {traceTjColors.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-1 border-t border-slate-200">
                {traceTjColors.map((hex) => {
                  const hidden = traceHiddenTjColors.has(hex)
                  return (
                    <button
                      key={hex}
                      type="button"
                      title={hex}
                      aria-label={`Toggle TJ stroke colour ${hex}`}
                      onClick={() => setTraceHiddenTjColors((prev) => {
                        const next = new Set(prev)
                        if (next.has(hex)) next.delete(hex)
                        else next.add(hex)
                        return next
                      })}
                      className={clsx(
                        'w-6 h-6 rounded border',
                        hidden ? 'border-slate-300' : 'border-transparent'
                      )}
                      style={{ backgroundColor: hidden ? 'transparent' : hex }}
                    />
                  )
                })}
              </div>
            )}
          </div>
        )}

        {/* Only while the sheet is closed. */}
        {chipShown && (
          <MapFareChip
          // The same pair as the desktop card.
            endpoints={railEndpoints}
            // The chosen journey, never just the first.
            journey={activeJourney}
            hasError={!!fareError}
            isLoading={fareLoading}
            // Full; the card already shows what peek would.
            onOpen={(rects) => {
              haptic()
              setChipRects(rects)
              openFareSheet('full')
            }}
            onClear={clearRoute}
            onHeight={setChipPx}
            instant={chipInstant}
            hidden={chipGhosted}
            onDragStart={(rects, clientY) => {
              setChipRects(rects)
              chipDragRef.current = { startY: clientY, live: false, last: null }
              setChipDragging(true)
              openFareSheet('peek')
            }}
            onDragMove={(clientY, t) => {
              const drag = chipDragRef.current
              const sheet = externalDragRef.current
              if (!drag) return
              if (!sheet) {
                drag.last = [clientY, t]
                return
              }
              if (!drag.live) {
                drag.live = true
                sheet.start(drag.startY)
                setChipGhosted(true)
              }
              sheet.move(clientY, t)
            }}
            onDragEnd={() => {
              const drag = chipDragRef.current
              const sheet = externalDragRef.current
              chipDragRef.current = null
              if (sheet && drag) {
                if (!drag.live) {
                  sheet.start(drag.startY)
                  if (drag.last) sheet.move(...drag.last)
                }
                sheet.end()
              }
              setChipDragging(false)
              setChipGhosted(false)
            }}
          />
        )}

        {/* Cards pushed over a surface. A new `baseKey` closes them. */}
        <PaneStackProvider
          baseKey={baseSelectionKey}
          // End the isolate when its card leaves, or the map stays dim.
          onEntriesChange={handleDeckPanes}
        >
          <StationSheet
            operator={selectedStation?.operator ?? null}
            code={selectedStation?.code ?? null}
            onFrame={handlePillFrame}
            onDockChange={handleDockChange}
            otwOpen={otwOpen}
            onOtwOpenChange={setOtwOpen}
            otwTriggerOutside={!(routePair.fromId && routePair.toId)}
            floatingTints={stationTints}
            onFloatingHeaderHeight={setFloatingHeaderPx}
            onClose={() => setSelectedStation(null)}
            onSelectDeparture={handleSelectDeparture}
            onIsolateLine={handleIsolateLine}
            // Start fading now, unless a hub is replacing it.
            onDismissStart={() => {
              beginSurfaceDismiss()
              // The pill rides down.
              setDockActive(false)
              if (!selectedHubSlug) beginSpotlightExit()
            }}
          />

          {/* Only for the camera. Without it, the map moves after the card has gone. */}
          <MapFareSheet
            key={fareSheet?.id ?? 'closed'}
            open={!!fareSheet}
            initialSnap={fareSheet?.snap}
            morphFrom={chipRects
              ? <MapFareChipGhost rects={chipRects} criteria={fareQuery.criteria} endpoints={railEndpoints} journey={activeJourney} hasError={!!fareError} isLoading={fareLoading} />
              : undefined}
            externalDragRef={externalDragRef}
            onFrame={handleFareFrame}
            query={fareQuery}
            // A sheet on phones, a card on desktop. The map owns the selection.
            selectedIndex={selectedJourney}
            onSelectIndex={setSelectedJourney}
            shareKey={activeJourney?.key ?? null}
            floatingTints={routeTints}
            onFloatingHeaderHeight={setFloatingHeaderPx}
            onPickOnMap={setPickingEndpoint}
            onDismissStart={beginSurfaceDismiss}
            openFrom={railOrigin}
            onClose={() => {
              setFareSheet(null)
              setRailMorph(null)
              // The chip appears where the ghost is.
              setChipInstant(!!chipRects)
              setChipRects(null)
              setCornerKnocked(false)
            }}
          />

          <HubSheet
            slug={selectedHubSlug}
            onFrame={handlePillFrame}
            onDockChange={handleDockChange}
            otwOpen={otwOpen}
            onOtwOpenChange={setOtwOpen}
            otwTriggerOutside={!(routePair.fromId && routePair.toId)}
            floating
            onFloatingHeaderHeight={setFloatingHeaderPx}
            initialMemberId={selectedHubMember}
            onSelectDeparture={handleHubSelectDeparture}
            onIsolateLine={handleIsolateLine}
            onClose={() => setSelectedHubSlug(null)}
            onDismissStart={() => {
              beginSurfaceDismiss()
              setDockActive(false)
              if (!selectedStation) beginSpotlightExit()
            }}
          />

          {/* Closing it ends the isolate. */}
          <LineSheet
            lineKey={openLineKey}
            floatingTints={lineTints}
            onFloatingHeaderHeight={setFloatingHeaderPx}
            closeSignal={lineCloseSignal}
            onClose={() => setOpenLineKey(null)}
            onDismissStart={() => {
              beginSurfaceDismiss()
              endIsolate()
            }}
            // Back to the station, after the exit.
            onBack={isolateOrigin
              ? () => {
                  setOpenLineKey(null)
                  setSelectedStation(isolateOrigin)
                  setIsolateOrigin(null)
                }
              : undefined}
          />
        </PaneStackProvider>
      </main>
    </RailYieldedContext>
  )
}
