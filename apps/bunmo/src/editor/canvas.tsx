import { useEffect, useMemo, useRef, useState } from 'react'
import {
  addCorner, addLink, addStation, areaOutline, boxBetween, BRT_MARKER, closeOutline, drawArea, drawIcon, drawText, edgeOf, fit, GRID, hitTest, iconRect, INK, isRail, isStrip, LINE, LINK_WIDTH,
  detachLine, markerRings, moveCorner, moveDecor, moveNode, openRenderer, placeLabels, RAIL_MARKER, stationsAlong, toWorld, trackEdge, trackFill, wheelFactor, WHITE, zoomAt,
  type Area, type Camera, type DecorRef, type DraftPoint, type Hit, type MapDoc, type Point, type Rect, type Renderer, type Scene, type Shape, type Size
} from '@commute/bunmo-renderer/editor'
import { dismissSplash } from '../splash'
import { easeFlight, FLIGHT_MS, PANEL_PX, reveal } from './flight'
import Hints from './hints'
import { addDraftPoint, addOutlinePoint, canDetach, canDrag, crossingsOf, edit, finishDraft, getState, PLACEHOLDER, putBox, putDecor, routeTo, sceneOf, set, shownDoc, useEditor, type EditorState, type Selection } from './store'

const ACCENT = '#2F7BF6'
const GLOW = '#A9CBFF'
const WARNING = '#F59E0B'
const DRAG_PX = 4
/** What the toolbar and the hints cover beyond the margin of a fitted map. */
const BARS_PX = 40
/** Close enough to see which dot is meant. */
const SHOW_ZOOM = 1

export interface CanvasHandle {
  renderer: Renderer | null
  scene: Scene
  fit(): void
  zoom(factor: number): void
  /** Brings a station to the middle. */
  show(node: string): void
  /** Flies to a station that's off screen or under the panel. */
  reveal(node: string): void
}

const snap = (p: Point, step = GRID): Point => ({ x: Math.round(p.x / step) * step, y: Math.round(p.y / step) * step })
/** Text and icons always take these finer steps, and the rest do while Shift is held. */
const FINE = GRID / 2

/** Corners to drag, and the middles of sides, which become corners. */
function areaHandles({ kind, points }: Area): { at: Point, corner: number, middle: boolean }[] {
  const corners = points.map((at, corner) => ({ at, corner, middle: false }))
  if (kind === 'connection') return corners
  const sides = isStrip(kind) ? points.slice(1) : points
  return [...corners, ...sides.map((_, i) => {
    const [a, b] = [points[i], points[(i + 1) % points.length]]
    return { at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, corner: i, middle: true }
  })]
}

function selectedArea(doc: MapDoc, selection: Selection | null) {
  return selection?.kind === 'area' ? doc.areas.find(a => a.id === selection.id) : undefined
}

function handleAt(doc: MapDoc, selection: Selection | null, p: Point, slack: number) {
  const area = selectedArea(doc, selection)
  return area && areaHandles(area).find(h => Math.hypot(h.at.x - p.x, h.at.y - p.y) <= 10 + slack)
}

function frame({ at, along, width, height }: Rect, color: string): Shape {
  const [w, h] = [width / 2 + 8, height / 2 + 8]
  const points = [[-w, -h], [w, -h], [w, h], [-w, h], [-w, -h]].map(([x, y]) => ({ x: at.x + along.x * x - along.y * y, y: at.y + along.y * x + along.x * y }))
  return { kind: 'stroke', points, width: 4, color }
}

/** The whole map, in the middle of what the panel and the bars leave free. */
function framed({ bounds }: Scene, size: Size): Camera {
  const free = { width: Math.max(200, size.width - PANEL_PX), height: Math.max(200, size.height - BARS_PX) }
  const camera = bounds && size.width ? fit(bounds, free) : { x: 0, y: 0, zoom: 0.6 }
  return { ...camera, x: camera.x + (size.width - free.width) / 2 / camera.zoom }
}

function stationDot(at: Point, color: string): Shape[] {
  return [{ kind: 'disc', at, radius: BRT_MARKER.outer, inner: 0, color }, { kind: 'disc', at, radius: BRT_MARKER.inner, inner: 0, color: WHITE }]
}

function handle(at: Point, color: string): Shape[] {
  return [{ kind: 'disc', at, radius: 9, inner: 0, color }, { kind: 'disc', at, radius: 5.5, inner: 0, color: WHITE }]
}

function selectionShapes(doc: MapDoc, scene: Scene, state: EditorState): { under: Shape[], over: Shape[] } {
  const under: Shape[] = []
  const over: Shape[] = []
  const { selection } = state
  const bendAt = (id: string) => scene.lines.flatMap(l => l.stops).find(s => s.node === id)?.at ?? doc.nodes[id]
  if (selection?.kind === 'line') {
    const line = doc.lines.find(l => l.id === selection.id)
    if (line) {
      const { points } = scene.lines.find(l => l.id === line.id)!
      under.push({ kind: 'stroke', points, width: LINE[line.type].outline + 14, color: GLOW })
      for (const id of new Set(line.path)) if (!doc.nodes[id].station) over.push(...handle(bendAt(id), ACCENT))
    }
  } else if (selection?.kind === 'node' && doc.nodes[selection.id]) {
    const rings = markerRings(scene, selection.id, ACCENT)
    over.push(...(rings.length ? rings : handle(bendAt(selection.id), ACCENT)))
  } else if (selection?.kind === 'link') {
    const link = scene.links.find(l => l.id === selection.id)
    if (link) under.push({ kind: 'stroke', points: link.points, width: LINK_WIDTH + 14, color: GLOW })
  } else if (selection?.kind === 'area') {
    const area = doc.areas.find(a => a.id === selection.id)
    if (area) {
      const points = isStrip(area.kind) ? area.points : [...area.points, area.points[0]]
      over.push({ kind: 'stroke', points, width: 3, color: ACCENT })
      for (const { at, corner, middle } of areaHandles(area)) {
        if (middle) over.push({ kind: 'disc', at, radius: 6, inner: 0, color: ACCENT })
        else if (corner === selection.corner) over.push({ kind: 'disc', at, radius: 13, inner: 0, color: ACCENT })
        else over.push(...handle(at, ACCENT))
      }
    }
  } else if (selection?.kind === 'text') {
    const text = scene.texts.find(t => t.id === selection.id)
    if (text) over.push(frame(text.rect, ACCENT))
  } else if (selection?.kind === 'icon') {
    const icon = doc.icons.find(i => i.id === selection.id)
    if (icon) over.push(frame(iconRect(icon), ACCENT))
  }
  if (state.linkFrom) over.push(...markerRings(scene, state.linkFrom, ACCENT))
  return { under, over }
}

const nodeOn = (doc: MapDoc, p: Point) => Object.values(doc.nodes).find(n => n.x === p.x && n.y === p.y)

/** What a click adds to the line being drawn. Existing bends stay bends, so following a line adds no stops to it. */
function target(doc: MapDoc, hit: Hit | null, p: Point, bend: boolean): DraftPoint {
  const node = hit?.kind === 'node' ? doc.nodes[hit.id] : nodeOn(doc, snap(p))
  return node ? { x: node.x, y: node.y, station: !!node.station } : { ...snap(p), station: !bend }
}

/** Where a new corner would go. The ones already there catch it, as they can be on half steps. */
const cornerSpot = (outline: Point[] | null, p: Point, step: number): Point =>
  outline?.find(o => Math.hypot(o.x - p.x, o.y - p.y) < FINE / 2) ?? snap(p, step)

/** Where a new station would go: along a clicked line, or on the grid. `taken` is the station already there. */
function stationSpot(doc: MapDoc, hit: Hit | null, p: Point, step: number): { at: Point, taken?: string } {
  let at = snap(p, step)
  if (hit?.kind === 'node') at = { x: doc.nodes[hit.id].x, y: doc.nodes[hit.id].y }
  else if (hit?.kind === 'line') {
    const [a, b] = hit.segment.map(id => doc.nodes[id])
    const length = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y))
    const t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / ((b.x - a.x) ** 2 + (b.y - a.y) ** 2)
    const along = Math.max(0, Math.min(length, Math.round(t * length / step) * step)) / length
    at = { x: a.x + (b.x - a.x) * along, y: a.y + (b.y - a.y) * along }
  }
  const node = nodeOn(doc, at)
  return { at, taken: node?.station && node.id }
}

type Drag =
  /** `click` is what gets selected if it turns out not to be a drag. */
  | { kind: 'pan', from: Point, camera: Camera, moved: boolean, click?: { hit: Hit | null } }
  /** With `line`, only that line moves, off the track it shares. */
  | { kind: 'node', id: string, line?: string, from: Point, to: Point, base: MapDoc, at: Point, start: Point, moved: boolean, slow?: boolean }
  /** An area, text or icon; or, with `corner`, one corner of an area. */
  | { kind: 'decor', ref: DecorRef, corner?: number, from: Point, to: Point, base: MapDoc, at: Point, start: Point, moved: boolean, slow?: boolean }
  | { kind: 'box', start: Point }
  | { kind: 'put' }

type Moving = Extract<Drag, { kind: 'node' | 'decor' }>

/** Placing names takes longer than this only on huge maps. */
const SLOW_MS = 30
/** How long the pointer rests before names find their places. Longer than a slow step takes, or they would mid-drag. */
const REST_MS = 300
let resting = 0

/** Puts the dragged thing on the grid point nearest the pointer. */
function dragOn(d: Moving, halves: boolean) {
  const fine = halves || (d.kind === 'decor' && d.ref.kind !== 'area')
  const to = snap({ x: d.start.x + d.to.x - d.from.x, y: d.start.y + d.to.y - d.from.y }, fine ? FINE : GRID)
  if (to.x === d.at.x && to.y === d.at.y) return
  d.at = to
  // Always from where the drag began, so bends don't pile up along the way.
  const preview = dropped(d)
  clearTimeout(resting)
  if (d.slow) {
    set({ preview })
    resting = window.setTimeout(() => getState().preview === preview && set({ preview: placeLabels(preview) }), REST_MS)
    return
  }
  const start = performance.now()
  set({ preview: placeLabels(preview) })
  d.slow = performance.now() - start > SLOW_MS
}

/** The map with the dragged thing where it is now. */
function dropped(d: Moving): MapDoc {
  if (d.kind === 'node' && d.line) return detachLine(d.base, d.line, d.id, d.at)
  if (d.kind === 'node') return moveNode(d.base, d.id, d.at)
  if (d.corner !== undefined) return moveCorner(d.base, d.ref.id, d.corner, d.at)
  return moveDecor(d.base, d.ref, { x: d.at.x - d.start.x, y: d.at.y - d.start.y })
}

export default function MapCanvas({ handleRef }: { handleRef: React.RefObject<CanvasHandle | null> }) {
  const state = useEditor()
  const doc = shownDoc(state)
  const scene = useMemo(() => sceneOf(doc), [doc])
  const crossings = useMemo(() => crossingsOf(doc), [doc])
  const canvas = useRef<HTMLCanvasElement>(null)
  const [renderer, setRenderer] = useState<Renderer | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [size, setSize] = useState<Size>({ width: 0, height: 0 })
  const [camera, setCamera] = useState<Camera | null>(null)
  const [cursor, setCursor] = useState<Point | null>(null)
  const [space, setSpace] = useState(false)
  const [shift, setShift] = useState(false)
  const drag = useRef<Drag | null>(null)
  const flight = useRef<{ to: Camera, frame: number } | null>(null)
  const [panning, setPanning] = useState(false)
  const [boxFrom, setBoxFrom] = useState<Point | null>(null)

  useEffect(() => {
    return openRenderer(canvas.current!, setRenderer, setFailed)
  }, [])

  useEffect(() => {
    if (failed) dismissSplash()
  }, [failed])

  useEffect(() => {
    const el = canvas.current!
    const observer = new ResizeObserver(() => setSize({ width: el.clientWidth, height: el.clientHeight }))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const view: Camera = useMemo(
    () => camera ?? (framed(scene, size)),
    // The first view follows the map until the camera is moved.
    [camera, scene, size]
  )
  const land = () => {
    if (flight.current) cancelAnimationFrame(flight.current.frame)
    flight.current = null
  }
  useEffect(() => land, [])
  const slack = 6 / view.zoom
  const { tool, draft, flipped, adding, outline } = state
  const step = shift ? FINE : GRID
  const halves = shift && (tool === 'station' || adding?.kind === 'area' || (!!state.preview && state.selection?.kind !== 'text' && state.selection?.kind !== 'icon'))
  // Names cover free grid points, which these tools need to reach.
  const names = tool === 'select' || tool === 'link'

  const hover = useMemo(() => {
    if (!cursor || panning || space) return null
    const p = toWorld(view, size, cursor)
    const hit = hitTest(doc, scene, p, slack, names)
    return { p, hit, spot: tool === 'add' ? { ...cornerSpot(outline, p, step), station: false } : target(doc, hit, p, shift), taken: stationSpot(doc, hit, p, step).taken }
  }, [cursor, panning, space, shift, step, tool, outline, view, size, doc, scene, slack, names])
  const grabbable = hover && tool === 'select' ? handleAt(doc, state.selection, hover.p, slack) : undefined
  const pointer = hover && { ...hover, handle: grabbable && (grabbable.middle ? 'middle' as const : 'corner' as const) }

  const overlay = useMemo(() => {
    const { under, over } = selectionShapes(doc, scene, state)
    for (const { at, line } of crossings.flatMap(c => c.markers)) {
      const radius = isRail(line.type) ? RAIL_MARKER.outer : BRT_MARKER.outer
      over.push({ kind: 'disc', at, radius: radius + 7, inner: radius + 1, color: WARNING })
    }
    if (tool === 'line') {
      const style = LINE[draft?.line.type ?? state.newType]
      const points = draft ? [...draft.points, ...(hover ? routeTo(draft.points, hover.spot, flipped) : [])] : []
      if (points.length > 1) {
        over.push({ kind: 'stroke', points, width: style.outline, color: WHITE })
        over.push(...trackEdge(draft!.line, points), ...trackFill(draft!.line, points))
      }
      if (points.length > 1) for (const id of stationsAlong(doc, points)) over.push(...stationDot(doc.nodes[id], INK))
      for (const p of draft?.points ?? []) over.push(...(p.station ? stationDot(p, INK) : handle(p, edgeOf(draft!.line.color) ?? draft!.line.color)))
      if (hover) over.push(...(hover.spot.station ? stationDot : handle)(hover.spot, ACCENT))
    } else if (tool === 'station' && hover) {
      const { at, taken } = stationSpot(doc, hover.hit, hover.p, step)
      over.push(...(taken ? markerRings(scene, taken, ACCENT) : stationDot(at, ACCENT)))
    } else if (tool === 'link' && hover?.hit?.kind === 'node') {
      over.push(...markerRings(scene, hover.hit.id, ACCENT))
    } else if (adding?.kind === 'area' && adding.area === 'connection') {
      const to = hover && snap(hover.p, step)
      if (boxFrom && to && boxFrom.x !== to.x && boxFrom.y !== to.y) {
        const area: Area = { id: '', kind: 'connection', points: boxBetween(boxFrom, to), width: 0 }
        over.push(...drawArea(area, areaOutline(area)))
      } else if (to) over.push(...handle(to, ACCENT))
    } else if (adding?.kind === 'area') {
      const to = hover && cornerSpot(outline, hover.p, step)
      const points = outline ? [...outline, ...(to ? routeTo(outline, to, flipped) : [])] : []
      if (points.length > 2 && !isStrip(adding.area)) {
        const closed = closeOutline(points)
        over.push({ kind: 'stroke', points: [...closed, closed[0]], width: 2, color: GLOW })
      }
      if (points.length > 1) over.push({ kind: 'stroke', points, width: 4, color: ACCENT })
      for (const p of outline ?? []) over.push(...handle(p, ACCENT))
      if (to) over.push(...handle(to, ACCENT))
    } else if (adding && hover) {
      const to = snap(hover.p, FINE)
      over.push(...adding.kind === 'icon'
        ? drawIcon({ id: '', ...to, icon: adding.icon })
        : drawText({ id: '', ...to, text: PLACEHOLDER[adding.style], style: adding.style, turn: 0 }))
    }
    return { under, over }
  }, [doc, scene, crossings, state, tool, draft, flipped, hover, step, adding, outline, boxFrom])

  useEffect(() => {
    renderer?.setLayer('ground', scene.shapes.slice(0, scene.ground))
    renderer?.setLayer('map', scene.shapes.slice(scene.ground))
  }, [renderer, scene])
  useEffect(() => {
    renderer?.setLayer('under', overlay.under)
    renderer?.setLayer('over', overlay.over)
  }, [renderer, overlay])
  useEffect(() => {
    if (!renderer || !size.width) return
    const frame = requestAnimationFrame(() => {
      renderer.draw(view, size, devicePixelRatio, state.grid ? (halves ? FINE : GRID) : 0)
      dismissSplash()
    })
    return () => cancelAnimationFrame(frame)
  }, [renderer, scene, overlay, view, size, state.grid, halves])

  useEffect(() => {
    const flyTo = (to: Camera) => {
      land()
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
        setCamera(to)
        return
      }
      const start = performance.now()
      const step = (now: number) => {
        const t = easeFlight((now - start) / FLIGHT_MS)
        setCamera({ x: view.x + (to.x - view.x) * t, y: view.y + (to.y - view.y) * t, zoom: to.zoom })
        flight.current = t < 1 ? { to, frame: requestAnimationFrame(step) } : null
      }
      flight.current = { to, frame: requestAnimationFrame(step) }
    }
    handleRef.current = {
      renderer,
      scene,
      fit: () => {
        land()
        setCamera(null)
      },
      zoom: (factor) => {
        land()
        setCamera(zoomAt(view, size, { x: (size.width - PANEL_PX) / 2, y: size.height / 2 }, factor, framed(scene, size).zoom))
      },
      show: (node) => {
        const at = scene.spots.get(node)?.[0].at
        const zoom = Math.max(view.zoom, SHOW_ZOOM)
        land()
        if (at) setCamera({ x: at.x + PANEL_PX / 2 / zoom, y: at.y, zoom })
      },
      reveal: (node) => {
        const at = scene.spots.get(node)?.[0].at
        // A map that still fits itself always shows everything. Mid-flight, what counts is where it lands.
        const to = camera && at && reveal(flight.current?.to ?? view, size, at)
        if (to) flyTo(to)
      }
    }
  }, [handleRef, renderer, scene, camera, view, size])

  useEffect(() => {
    const el = canvas.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      land()
      const box = el.getBoundingClientRect()
      setCamera(c => zoomAt(c ?? view, size, { x: e.clientX - box.left, y: e.clientY - box.top }, wheelFactor(e), framed(scene, size).zoom))
    }
    // React's own wheel listener is passive and can't stop the page zooming.
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [view, size, scene])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      setShift(e.shiftKey)
      const d = drag.current
      // Or the browser opens its menu.
      if (e.key === 'Alt' && d) e.preventDefault()
      if (e.key === 'Shift' && (d?.kind === 'node' || d?.kind === 'decor') && d.moved) dragOn(d, e.shiftKey)
      if (e.code !== 'Space' || (e.target as HTMLElement).closest('input, textarea, select, button')) return
      e.preventDefault()
      setSpace(e.type === 'keydown')
    }
    const blur = () => {
      setSpace(false)
      setShift(false)
    }
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', key)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('keyup', key)
      window.removeEventListener('blur', blur)
    }
  }, [])

  const local = (e: React.PointerEvent): Point => {
    const box = canvas.current!.getBoundingClientRect()
    return { x: e.clientX - box.left, y: e.clientY - box.top }
  }

  function down(e: React.PointerEvent<HTMLCanvasElement>) {
    if (drag.current) return
    land()
    if (state.addMenu) set({ addMenu: false })
    ;(document.activeElement as HTMLElement | null)?.blur()
    e.currentTarget.setPointerCapture(e.pointerId)
    // From the first touch the view is yours: no more fitting to the map.
    if (!camera) setCamera(view)
    const at = local(e)
    const p = toWorld(view, size, at)
    if (e.button !== 0 || space) {
      drag.current = { kind: 'pan', from: at, camera: view, moved: false }
      setPanning(true)
      return
    }
    const hit = hitTest(doc, scene, p, slack, names)
    if (tool === 'line') {
      addDraftPoint(target(doc, hit, p, e.shiftKey), e.altKey)
      return
    }
    if (tool === 'station') {
      const { at: spot, taken } = stationSpot(doc, hit, p, e.shiftKey ? FINE : GRID)
      if (taken) set({ selection: { kind: 'node', id: taken } })
      else {
        let id = ''
        edit((d) => {
          const added = addStation(d, spot)
          id = added.id
          return added.doc
        })
        set({ selection: { kind: 'node', id } })
      }
      return
    }
    if (tool === 'link') {
      if (hit?.kind !== 'node' || !doc.nodes[hit.id].station) set({ linkFrom: null })
      else if (!state.linkFrom) set({ linkFrom: hit.id })
      else {
        const from = state.linkFrom
        edit(d => addLink(d, from, hit.id))
        set({ linkFrom: null })
      }
      return
    }
    if (tool === 'add') {
      const spot = cornerSpot(outline, p, e.shiftKey ? FINE : GRID)
      if (adding?.kind !== 'area') drag.current = { kind: 'put' }
      else if (adding.area === 'connection') {
        drag.current = { kind: 'box', start: spot }
        setBoxFrom(spot)
      } else addOutlinePoint(spot)
      return
    }
    const { selection } = state
    const area = selectedArea(doc, selection)
    const grabbed = handleAt(doc, selection, p, slack)
    if (area && grabbed) {
      const { at: start, middle } = grabbed
      const corner = middle ? grabbed.corner + 1 : grabbed.corner
      set({ selection: { kind: 'area', id: area.id, ...!middle && { corner } } })
      drag.current = { kind: 'decor', ref: { kind: 'area', id: area.id }, corner, from: p, to: p, base: middle ? addCorner(doc, area.id, grabbed.corner, start) : doc, at: start, start, moved: false }
      return
    }
    if (e.altKey && selection?.kind === 'line' && canDetach(doc, selection, hit)) {
      const start = doc.nodes[hit.id]
      drag.current = { kind: 'node', id: hit.id, line: selection.id, from: p, to: p, base: doc, at: start, start, moved: false }
      return
    }
    if (!canDrag(doc, selection, hit)) {
      drag.current = { kind: 'pan', from: at, camera: view, moved: false, click: { hit } }
      return
    }
    set({ selection: hit })
    if (hit?.kind === 'text' || hit?.kind === 'icon' || hit?.kind === 'area') {
      const start = hit.kind === 'area' ? area!.points[0] : (hit.kind === 'text' ? doc.texts : doc.icons).find(i => i.id === hit.id)!
      drag.current = { kind: 'decor', ref: hit, from: p, to: p, base: doc, at: start, start, moved: false }
    } else if (hit?.kind === 'node') {
      const start = doc.nodes[hit.id]
      drag.current = { kind: 'node', id: hit.id, from: p, to: p, base: doc, at: start, start, moved: false }
    }
  }

  function move(e: React.PointerEvent) {
    const at = local(e)
    setCursor(at)
    setShift(e.shiftKey)
    const d = drag.current
    if (!d || d.kind === 'box' || d.kind === 'put') return
    if (d.kind === 'pan') {
      if (!d.moved && Math.hypot(at.x - d.from.x, at.y - d.from.y) < DRAG_PX) return
      d.moved = true
      setPanning(true)
      setCamera({ ...d.camera, x: d.camera.x - (at.x - d.from.x) / d.camera.zoom, y: d.camera.y - (at.y - d.from.y) / d.camera.zoom })
      return
    }
    const p = toWorld(view, size, at)
    if (!d.moved && Math.hypot(p.x - d.from.x, p.y - d.from.y) * view.zoom < DRAG_PX) return
    d.moved = true
    d.to = p
    dragOn(d, e.shiftKey)
  }

  function up(e: React.PointerEvent) {
    const d = drag.current
    drag.current = null
    setPanning(false)
    const p = toWorld(view, size, local(e))
    if (d?.kind === 'put') {
      // On release, or the press would take the focus back from the text field.
      putDecor(snap(p, FINE))
      return
    }
    if (d?.kind === 'box') {
      setBoxFrom(null)
      putBox(d.start, snap(p, e.shiftKey ? FINE : GRID))
      return
    }
    if (d?.kind === 'pan' && d.click && !d.moved) set({ selection: d.click.hit })
    if ((d?.kind !== 'node' && d?.kind !== 'decor') || !d.moved) return
    if (d.at.x === d.start.x && d.at.y === d.start.y) {
      set({ preview: null })
      return
    }
    const next = dropped(d)
    edit(() => next)
    if (d.kind === 'decor') return
    // Stays selected, to go on with its next bend. The stretch that was clicked may be gone.
    if (d.line) {
      set({ selection: { kind: 'line', id: d.line } })
      return
    }
    // Dropped on another node, the two become one and may keep the other's id.
    const landed = Object.values(next.nodes).find(n => n.x === d.at.x && n.y === d.at.y)
    if (landed) set({ selection: { kind: 'node', id: landed.id } })
  }

  function cancel() {
    drag.current = null
    setBoxFrom(null)
    setPanning(false)
    set({ preview: null })
  }

  const cursorStyle = panning ? 'grabbing' : space ? 'grab' : tool === 'select' ? (grabbable || canDrag(doc, state.selection, hover?.hit ?? null) ? 'move' : hover?.hit ? 'pointer' : 'default') : 'crosshair'
  return (
    <div className="absolute inset-0">
      <canvas
        ref={canvas}
        className="size-full touch-none"
        style={{ cursor: cursorStyle }}
        aria-label="Map canvas"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={cancel}
        onPointerLeave={() => setCursor(null)}
        onDoubleClick={() => finishDraft()}
        onContextMenu={e => e.preventDefault()}
      />
      <Hints state={state} now={{ pointer, space, boxing: !!boxFrom }} />
      {failed && <p role="alert" className="absolute inset-0 grid place-items-center bg-white p-8 text-center text-slate-700">{failed}</p>}
    </div>
  )
}
