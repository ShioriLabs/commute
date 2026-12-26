import { useEffect, useMemo, useRef, type CSSProperties } from 'react'
import clsx from 'clsx'
import { FDTJ_ANCHOR_X, FDTJ_ANCHOR_Y, FDTJ_MAP_H, FDTJ_MAP_W } from 'utils/map-morph-camera'
import {
  orderSkeleton,
  orderStations,
  parsePath,
  type SkeletonStation,
  type SkeletonStroke
} from 'utils/map-skeleton-order'
import { useMapCamera } from '~/hooks/map-camera'

// The network drawing itself while the map loads, out from Manggarai. Matches the map's first
// camera, so it fades into the real lines.

/** As wide as the map's own lines, or the handoff looks like a swap. */
const STROKE_SCALE = 1

/**
 * In map units. Thicker than the artwork's 2, which vanishes at this scale. The outer radius still
 * matches.
 */
const STATION_RING = 6

/**
 * Drop markers outside the viewport; animating them costs frames. The margin keeps a ring that
 * still shows.
 */
const STATION_MARGIN = 80

/** Same for the lines, by their bounding box. The margin covers the line's width. */
const STROKE_MARGIN = 40

export interface SkeletonDoc {
  version: string
  viewBox: number[]
  strokes: SkeletonStroke[]
  stations: SkeletonStation[]
}

export type SkeletonPhase = 'drawing' | 'settling' | 'fading'

let pending: Promise<SkeletonDoc | null> | null = null

/** Load the geometry once; null on failure, retried next time. An import, so the URL is hashed and cached. */
export function prefetchMapSkeleton(): Promise<SkeletonDoc | null> {
  pending ??= import('../data/map-skeleton.json')
    .then(module => module.default as SkeletonDoc)
    .catch(() => {
      pending = null
      return null
    })
  return pending
}

/** Speed up what is left to fit `settleMs`, without a jump. Lines not started yet speed up too. */
export function fastForwardDraw(root: SVGSVGElement | null, settleMs: number): void {
  if (!root || typeof root.getAnimations !== 'function' || settleMs <= 0) return

  for (const animation of root.getAnimations({ subtree: true })) {
    const current = animation.currentTime
    const timing = animation.effect?.getComputedTiming()
    // Always numbers on a document timeline.
    if (typeof current !== 'number' || typeof timing?.endTime !== 'number') continue

    const remaining = timing.endTime - current
    // Never slow a line down.
    if (remaining <= settleMs) continue

    const rate = remaining / settleMs
    if (typeof animation.updatePlaybackRate === 'function') animation.updatePlaybackRate(rate)
    else animation.playbackRate = rate
  }
}

interface Props {
  doc: SkeletonDoc
  phase: SkeletonPhase
  /** How long a line takes. */
  strokeMs: number
  /** Between the first line's start and the last's. */
  spanMs: number
  /** How long the rest may take when sped up. */
  settleMs: number
  fadeMs: number
  /** How long a marker takes. */
  stationMs: number
}

export function MapSkeleton({ doc, phase, strokeMs, spanMs, settleMs, fadeMs, stationMs }: Props) {
  const [wrapRef, camera] = useMapCamera()
  const svgRef = useRef<SVGSVGElement>(null)

  /** Index before culling, since it is in the key; a shifted key restarts the animation. */
  const strokes = useMemo(
    () => orderSkeleton(doc.strokes, FDTJ_ANCHOR_X, FDTJ_ANCHOR_Y, spanMs)
      .map((stroke, index) => {
        const points = parsePath(stroke.d)
        let minX = Infinity
        let minY = Infinity
        let maxX = -Infinity
        let maxY = -Infinity
        for (const [x, y] of points) {
          if (x < minX) minX = x
          if (y < minY) minY = y
          if (x > maxX) maxX = x
          if (y > maxY) maxY = y
        }
        return { ...stroke, index, minX, minY, maxX, maxY }
      }),
    [doc, spanMs]
  )

  const stations = useMemo(
    () => orderStations(doc.stations ?? [], strokes, strokeMs),
    [doc, strokes, strokeMs]
  )

  /** Culled for drawing only; the order uses the full list. */
  const visibleStrokes = useMemo(() => {
    if (!camera) return []
    const width = wrapRef.current?.clientWidth ?? 0
    const height = wrapRef.current?.clientHeight ?? 0
    return strokes.filter((stroke) => {
      const minX = camera.tx + stroke.minX * camera.scale
      const minY = camera.ty + stroke.minY * camera.scale
      const maxX = camera.tx + stroke.maxX * camera.scale
      const maxY = camera.ty + stroke.maxY * camera.scale
      return maxX >= -STROKE_MARGIN && minX <= width + STROKE_MARGIN
        && maxY >= -STROKE_MARGIN && minY <= height + STROKE_MARGIN
    })
  }, [strokes, camera, wrapRef])

  const visibleStations = useMemo(() => {
    if (!camera) return []
    const width = wrapRef.current?.clientWidth ?? 0
    const height = wrapRef.current?.clientHeight ?? 0
    return stations.filter((station) => {
      const x = camera.tx + station.x * camera.scale
      const y = camera.ty + station.y * camera.scale
      return x >= -STATION_MARGIN && x <= width + STATION_MARGIN
        && y >= -STATION_MARGIN && y <= height + STATION_MARGIN
    })
  }, [stations, camera, wrapRef])

  useEffect(() => {
    if (phase === 'settling') fastForwardDraw(svgRef.current, settleMs)
  }, [phase, settleMs])

  return (
    <div
      ref={wrapRef}
      aria-hidden
      className={clsx(
        'map-skeleton absolute inset-0 overflow-hidden bg-map-paper',
        phase === 'fading' && 'map-skeleton-fading'
      )}
      style={{
        '--map-skeleton-stroke-ms': `${strokeMs}ms`,
        '--map-skeleton-fade-ms': `${fadeMs}ms`,
        '--map-skeleton-station-ms': `${stationMs}ms`
      } as CSSProperties}
    >
      {camera && (
        <svg
          ref={svgRef}
          width={FDTJ_MAP_W}
          height={FDTJ_MAP_H}
          viewBox={`0 0 ${FDTJ_MAP_W} ${FDTJ_MAP_H}`}
          // Never promote this to a layer; it is the whole map, tens of MB. Keep max-w-none, as on
          // the preview.
          className="absolute top-0 left-0 origin-top-left max-w-none"
          style={{ transform: `translate(${camera.tx}px, ${camera.ty}px) scale(${camera.scale})` }}
        >
          <g fill="none" strokeLinecap="round" strokeLinejoin="round">
            {visibleStrokes.map(stroke => (
              <path
                key={`${stroke.c}|${stroke.w}|${stroke.index}`}
                className="map-skeleton-path"
                d={stroke.d}
                stroke={stroke.c}
                strokeWidth={stroke.w * STROKE_SCALE}
                // One keyframe fits every length.
                pathLength={1}
                style={{ animationDelay: `${stroke.delayMs}ms` }}
              />
            ))}
          </g>
          {/* After the lines, timed to the track's own progress. */}
          {/* White like the tiles, not the paper colour. */}
          <g fill="#FFFFFF">
            {visibleStations.map(station => (
              <circle
                key={`${station.x}|${station.y}`}
                className="map-skeleton-station"
                cx={station.x}
                cy={station.y}
                r={station.r - STATION_RING / 2}
                stroke={station.c}
                strokeWidth={STATION_RING}
                style={{ animationDelay: `${station.delayMs}ms` }}
              />
            ))}
          </g>
        </svg>
      )}
    </div>
  )
}
