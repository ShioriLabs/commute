import { useCallback, useEffect, useRef, useState, type AnimationEvent, type TransitionEvent } from 'react'
import {
  cardWorldCamera,
  cardZoom,
  FDTJ_GRID,
  FDTJ_MAP_H,
  FDTJ_MAP_W,
  type FdtjTier,
  type PreviewCamera,
  pickTier,
  previewCamera,
  type TileRef,
  visibleTiles
} from 'utils/map-morph-camera'
import { MAP_PREVIEW_URL, mapTileUrl } from '~/lib/map-assets'
import { MapRoundelFaces } from './map-dark-filter'

const SHRINK_MS = 250
const FACE_IN_MS = 100
const FADE_MS = 200
const PAPER_MS = 150
const FALLBACK_MS = SHRINK_MS + 150

export interface CardFace {
  // The thumbnail's visual rect (padding box, hover scale included).
  rect: DOMRect
  radius: number
  // The card minus its thumbnail, pinned over the card's visual rect.
  face: HTMLElement
}

// Visual rects throughout: a hovered card wears scale-105 and the thumbnail scales with it.
export function cloneCardFace(card: HTMLElement): CardFace | null {
  const thumb = card.querySelector<HTMLElement>('[data-map-card-thumb]')
  if (!thumb) return null
  const rect = thumb.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return null
  const cardRect = card.getBoundingClientRect()
  const scaleNow = card.offsetWidth > 0 ? cardRect.width / card.offsetWidth : 1
  const cardRadius = parseFloat(getComputedStyle(card).borderTopLeftRadius) || 0

  const face = card.cloneNode(true) as HTMLElement
  face.querySelector('[data-map-card-thumb]')?.remove()
  Object.assign(face.style, {
    position: 'absolute',
    left: `${cardRect.left + (cardRect.width - card.offsetWidth) / 2}px`,
    top: `${cardRect.top + (cardRect.height - card.offsetHeight) / 2}px`,
    width: `${card.offsetWidth}px`,
    height: `${card.offsetHeight}px`,
    margin: '0',
    scale: String(scaleNow),
    transition: 'none',
    background: 'transparent',
    borderColor: 'transparent',
    boxShadow: 'none'
  })
  face.removeAttribute('href')
  face.setAttribute('tabindex', '-1')
  return { rect, radius: Math.max(0, cardRadius - card.clientLeft) * scaleNow, face }
}

const dpr = () => window.devicePixelRatio || 1

// The map in world units (1px = 1 map unit); the wrapper's transform is the camera.
function MapWorldLayer({ tiles, tiers }: { tiles: TileRef[], tiers: FdtjTier[] }) {
  const tw = FDTJ_MAP_W / FDTJ_GRID
  const th = FDTJ_MAP_H / FDTJ_GRID
  return (
    <>
      <img
        src={MAP_PREVIEW_URL}
        data-map-art
        alt=""
        draggable={false}
        decoding="sync"
        className="absolute top-0 left-0 max-w-none select-none"
        style={{ width: FDTJ_MAP_W, height: FDTJ_MAP_H }}
      />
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
    </>
  )
}

const cameraTransform = (cam: PreviewCamera) => `translate(${cam.tx}px, ${cam.ty}px) scale(${cam.scale})`

function uniqueTiles(lists: TileRef[][]): TileRef[] {
  const seen = new Map<string, TileRef>()
  for (const list of lists) for (const tile of list) seen.set(`${tile.r}-${tile.c}`, tile)
  return [...seen.values()]
}

// Phone: the map shrinks back into the home card, from wherever the camera was left.
// Falls back to a fade when the card isn't fully on screen.
export function ReturnShrinkOverlay({ camera, onDone }: { camera: PreviewCamera, onDone: () => void }) {
  const doneRef = useRef(false)
  const finish = useCallback(() => {
    if (doneRef.current) return
    doneRef.current = true
    onDone()
  }, [onDone])

  useEffect(() => {
    const timer = setTimeout(finish, FALLBACK_MS + FADE_MS)
    return () => clearTimeout(timer)
  }, [finish])

  const vw = window.innerWidth
  const vh = window.innerHeight
  // Home is only in the DOM from commit on, so the card is measured in the ref, and its
  // tier joins the stack then (tiles decode async either way).
  const [endTier, setEndTier] = useState<FdtjTier | null>(null)
  const tiles = uniqueTiles([visibleTiles(camera, vw, vh), visibleTiles(previewCamera(vw, vh), vw, vh)])
  const tiers = [...new Set([pickTier(camera.scale * dpr(), 1), ...(endTier ? [endTier] : [])])].sort((a, b) => a - b)

  const setRef = (node: HTMLDivElement | null) => {
    if (!node || node.dataset.armed) return
    node.dataset.armed = '1'
    const card = document.querySelector<HTMLElement>('[data-map-card-thumb]')?.closest<HTMLElement>('a')
    const face = card ? cloneCardFace(card) : null
    const end = face && isOnScreen(face.rect, vw, vh) ? cardWorldCamera(face.rect, vw, vh) : null
    const endZoom = face ? cardZoom(face.rect, vw, vh) : null
    const content = node.querySelector<HTMLElement>('[data-map-return-content]')
    const slot = node.querySelector<HTMLElement>('[data-map-return-face]')
    const shrink = !!(end && face && endZoom && slot)
    if (shrink) {
      setEndTier(pickTier(0.5 * endZoom.scale * dpr()))
      face.face.style.opacity = '0'
      face.face.style.transition = `opacity ${FACE_IN_MS}ms ease-out ${SHRINK_MS - FACE_IN_MS}ms`
      slot.appendChild(face.face)
    }
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!node.isConnected) return
        if (shrink) {
          const { top, right, bottom, left } = endZoom.inset
          node.style.clipPath = `inset(${top}px ${right}px ${bottom}px ${left}px round ${face.radius}px)`
          if (content) content.style.transform = cameraTransform(end)
          face.face.style.opacity = '1'
        } else {
          node.style.opacity = '0'
        }
      })
    })
  }

  const handleTransitionEnd = (event: TransitionEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return
    if (event.propertyName === 'clip-path' || event.propertyName === 'opacity') finish()
  }

  return (
    <div
      ref={setRef}
      aria-hidden
      onTransitionEnd={handleTransitionEnd}
      className="map-return-shrink fixed inset-0 z-map-morph overflow-hidden bg-map-paper pointer-events-none"
    >
      <div data-map-return-content className="map-return-content absolute top-0 left-0 origin-top-left" style={{ transform: cameraTransform(camera) }}>
        <MapWorldLayer tiles={tiles} tiers={tiers} />
      </div>
      <div data-map-return-face className="absolute inset-0" />
    </div>
  )
}

// Desktop back gesture: the map's controls are already gone, so paper settles over the
// last frame, then home's panel comes down onto it.
export function ReturnPaperOverlay({ camera, onDone }: { camera: PreviewCamera, onDone: () => void }) {
  const doneRef = useRef(false)
  const finish = useCallback(() => {
    if (doneRef.current) return
    doneRef.current = true
    onDone()
  }, [onDone])

  useEffect(() => {
    const timer = setTimeout(finish, PAPER_MS + 150)
    return () => clearTimeout(timer)
  }, [finish])

  const vw = window.innerWidth
  const vh = window.innerHeight
  const tiles = visibleTiles(camera, vw, vh)
  const tiers = [pickTier(camera.scale * dpr(), 1)]

  return (
    <div aria-hidden className="fixed inset-0 z-map-morph overflow-hidden bg-map-paper pointer-events-none">
      <div className="absolute top-0 left-0 origin-top-left" style={{ transform: cameraTransform(camera) }}>
        <MapWorldLayer tiles={tiles} tiers={tiers} />
      </div>
      <div
        className="map-paper-in absolute inset-0 bg-map-paper"
        onAnimationEnd={(event: AnimationEvent<HTMLDivElement>) => {
          if (event.target === event.currentTarget) finish()
        }}
      />
    </div>
  )
}

function isOnScreen(rect: DOMRect, vw: number, vh: number) {
  return rect.left >= -1 && rect.top >= -1 && rect.right <= vw + 1 && rect.bottom <= vh + 1
}
