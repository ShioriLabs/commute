import { fit, toWorld, wheelFactor, zoomAt, type Camera, type Size } from '../gl/camera'
import { openRenderer } from '../gl/open-renderer'
import type { Renderer } from '../gl/renderer'
import type { MapDoc, Point } from '../model/types'
import { buildScene } from '../scene/build-scene'
import { markerRings } from '../scene/rings'
import { tapAt, type Tap } from './tap'

export interface MapViewOptions {
  /** Null for a tap on neither a station nor a line. */
  onTap?(tap: Tap | null): void
  /** The map can't be drawn; `message` is fit to show. */
  onError?(message: string): void
  /** Colour of the ring around a selected station. */
  accent?: string
}

export interface MapView {
  setMap(doc: MapDoc): void
  /** Shows the whole map, and keeps it fitted until someone moves it. */
  fit(): void
  zoomBy(factor: number): void
  /** Rings a station by its node id; null clears it. */
  select(id: string | null): void
  dispose(): void
}

/** How far a press may wander and still be a tap, and how far around it reaches, in CSS pixels. */
const MOUSE = { wander: 4, reach: 6 }
const TOUCH = { wander: 10, reach: 14 }

/** Shows a map in a canvas that is sized by CSS. Drag, wheel and pinch move it. */
export function createMapView(canvas: HTMLCanvasElement, initial: MapDoc, { onTap, onError, accent = '#2F7BF6' }: MapViewOptions = {}): MapView {
  let doc = initial
  let scene = buildScene(doc)
  let renderer: Renderer | null = null
  let size: Size = { width: canvas.clientWidth, height: canvas.clientHeight }
  /** Null while the map is kept fitted. */
  let camera: Camera | null = null
  let selected: string | null = null
  let frame = 0

  const whole = (): Camera => scene.bounds && size.width ? fit(scene.bounds, size) : { x: 0, y: 0, zoom: 0.6 }
  const view = (): Camera => camera ?? whole()

  function redraw() {
    frame ||= requestAnimationFrame(() => {
      frame = 0
      if (size.width && size.height) renderer?.draw(view(), size, devicePixelRatio, 0)
    })
  }

  function uploadMap() {
    renderer?.setLayer('ground', scene.shapes.slice(0, scene.ground))
    renderer?.setLayer('map', scene.shapes.slice(scene.ground))
    uploadSelection()
  }

  function uploadSelection() {
    renderer?.setLayer('over', selected ? markerRings(scene, selected, accent) : [])
    redraw()
  }

  function move(next: Camera) {
    camera = next
    redraw()
  }

  const close = openRenderer(canvas, (r) => {
    renderer = r
    uploadMap()
  }, message => onError?.(message))

  const observer = new ResizeObserver(() => {
    size = { width: canvas.clientWidth, height: canvas.clientHeight }
    redraw()
  })
  observer.observe(canvas)

  const local = (e: MouseEvent): Point => {
    const box = canvas.getBoundingClientRect()
    return { x: e.clientX - box.left, y: e.clientY - box.top }
  }

  const fingers = new Map<number, Point>()
  let press: { at: Point, tap: boolean } | null = null

  /** Middle of the fingers, and how far apart they are. */
  function grip(): { at: Point, spread: number } {
    const [a, b = a] = fingers.values()
    return { at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, spread: Math.hypot(a.x - b.x, a.y - b.y) }
  }

  function down(e: PointerEvent) {
    if (fingers.size > 1) return
    const at = local(e)
    canvas.setPointerCapture(e.pointerId)
    fingers.set(e.pointerId, at)
    press = { at, tap: fingers.size === 1 && e.button === 0 }
  }

  function drag(e: PointerEvent) {
    if (!press || !fingers.has(e.pointerId)) return
    const at = local(e)
    if (press.tap) {
      if (Math.hypot(at.x - press.at.x, at.y - press.at.y) < (e.pointerType === 'mouse' ? MOUSE : TOUCH).wander) return
      press.tap = false
    }
    const before = grip()
    fingers.set(e.pointerId, at)
    const after = grip()
    const zoomed = before.spread && after.spread ? zoomAt(view(), size, before.at, after.spread / before.spread, whole().zoom) : view()
    move({ ...zoomed, x: zoomed.x - (after.at.x - before.at.x) / zoomed.zoom, y: zoomed.y - (after.at.y - before.at.y) / zoomed.zoom })
  }

  function up(e: PointerEvent) {
    if (!fingers.delete(e.pointerId)) return
    const tapped = press?.tap && e.type === 'pointerup'
    if (!fingers.size) press = null
    if (!tapped) return
    const { zoom } = view()
    const { reach } = e.pointerType === 'mouse' ? MOUSE : TOUCH
    onTap?.(tapAt(doc, scene, toWorld(view(), size, local(e)), reach / zoom))
  }

  function wheel(e: WheelEvent) {
    e.preventDefault()
    move(zoomAt(view(), size, local(e), wheelFactor(e), whole().zoom))
  }

  const { touchAction } = canvas.style
  canvas.style.touchAction = 'none'
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointermove', drag)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', up)
  canvas.addEventListener('wheel', wheel, { passive: false })

  return {
    setMap(next) {
      doc = next
      scene = buildScene(doc)
      if (selected && !doc.nodes[selected]?.station) selected = null
      uploadMap()
    },
    fit() {
      camera = null
      redraw()
    },
    zoomBy: factor => move(zoomAt(view(), size, { x: size.width / 2, y: size.height / 2 }, factor, whole().zoom)),
    select(id) {
      selected = id && doc.nodes[id]?.station ? id : null
      uploadSelection()
    },
    dispose() {
      cancelAnimationFrame(frame)
      observer.disconnect()
      canvas.style.touchAction = touchAction
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', drag)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', up)
      canvas.removeEventListener('wheel', wheel)
      close()
      // Late calls after this do nothing.
      renderer = null
    }
  }
}
