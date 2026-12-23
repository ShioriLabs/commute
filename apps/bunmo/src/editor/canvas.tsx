import { useEffect, useMemo, useRef, useState } from 'react'
import atlasUrl from '../assets/glyph-atlas.png'
import { fit, toWorld, zoomAt, type Camera, type Size } from '../gl/camera'
import { createRenderer, type Renderer } from '../gl/renderer'
import { addLink, addStation, moveNode, stationsAlong, type DraftPoint } from '../model/edit'
import { GRID, type MapDoc, type Point } from '../model/types'
import { buildScene, type Scene, type Shape } from '../scene/build-scene'
import { hitTest, type Hit } from '../scene/hit-test'
import { BRT_MARKER, INK, LINE, LINK_WIDTH, LOOSE_MARKER, RAIL_MARKER, WHITE } from '../scene/style'
import { addDraftPoint, edit, finishDraft, routeTo, set, shownDoc, useEditor, type EditorState } from './store'

const ACCENT = '#2F7BF6'
const GLOW = '#A9CBFF'
const DRAG_PX = 4

export interface CanvasHandle {
  renderer: Renderer | null
  scene: Scene
  fit(): void
  zoom(factor: number): void
}

const snap = (p: Point): Point => ({ x: Math.round(p.x / GRID) * GRID, y: Math.round(p.y / GRID) * GRID })

function markerRings(scene: Scene, node: string, color: string): Shape[] {
  const ring = (at: Point, r: number): Shape => ({ kind: 'disc', at, radius: r + 9, inner: r + 4, color })
  return [
    ...scene.markers.filter(m => m.node === node).map(m => ring(m.at, m.line.type === 'rail' ? RAIL_MARKER.outer : BRT_MARKER.outer)),
    ...scene.loose.filter(l => l.node === node).map(l => ring(l.at, LOOSE_MARKER.radius))
  ]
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

/** Where a new station would go: along a clicked line, or on the grid. `taken` is the station already there. */
function stationSpot(doc: MapDoc, hit: Hit | null, p: Point): { at: Point, taken?: string } {
  let at = snap(p)
  if (hit?.kind === 'node') at = { x: doc.nodes[hit.id].x, y: doc.nodes[hit.id].y }
  else if (hit?.kind === 'line') {
    const [a, b] = hit.segment.map(id => doc.nodes[id])
    const length = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y))
    const t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / ((b.x - a.x) ** 2 + (b.y - a.y) ** 2)
    const along = Math.max(0, Math.min(length, Math.round(t * length / GRID) * GRID)) / length
    at = { x: a.x + (b.x - a.x) * along, y: a.y + (b.y - a.y) * along }
  }
  const node = nodeOn(doc, at)
  return { at, taken: node?.station && node.id }
}

type Drag =
  | { kind: 'pan', from: Point, camera: Camera, moved: boolean, click: boolean }
  | { kind: 'node', id: string, from: Point, base: MapDoc, at: Point, start: Point, moved: boolean }

export default function MapCanvas({ handleRef }: { handleRef: React.RefObject<CanvasHandle | null> }) {
  const state = useEditor()
  const doc = shownDoc(state)
  const scene = useMemo(() => buildScene(doc), [doc])
  const canvas = useRef<HTMLCanvasElement>(null)
  const [renderer, setRenderer] = useState<Renderer | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [size, setSize] = useState<Size>({ width: 0, height: 0 })
  const [camera, setCamera] = useState<Camera | null>(null)
  const [cursor, setCursor] = useState<Point | null>(null)
  const [space, setSpace] = useState(false)
  const [shift, setShift] = useState(false)
  const drag = useRef<Drag | null>(null)
  const [panning, setPanning] = useState(false)

  useEffect(() => {
    const el = canvas.current!
    let current: Renderer | null = null
    let gone = false
    const image = new Image()
    image.src = atlasUrl
    const start = () => {
      if (gone) return
      current = createRenderer(el, image)
      if (!current) setFailed('This browser can’t draw the map: it has no WebGL2, or it is turned off.')
      setRenderer(current)
    }
    const lost = (e: Event) => {
      // Without this the browser never gives the context back.
      e.preventDefault()
      current = null
      setRenderer(null)
    }
    el.addEventListener('webglcontextlost', lost)
    el.addEventListener('webglcontextrestored', start)
    image.decode().then(start, () => !gone && setFailed('The map’s letters could not be loaded. Reload the page.'))
    return () => {
      gone = true
      el.removeEventListener('webglcontextlost', lost)
      el.removeEventListener('webglcontextrestored', start)
      current?.dispose()
    }
  }, [])

  useEffect(() => {
    const el = canvas.current!
    const observer = new ResizeObserver(() => setSize({ width: el.clientWidth, height: el.clientHeight }))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const view: Camera = useMemo(
    () => camera ?? (scene.bounds && size.width ? fit(scene.bounds, size) : { x: 0, y: 0, zoom: 0.6 }),
    // The first view follows the map until the camera is moved.
    [camera, scene, size]
  )
  const slack = 6 / view.zoom

  const hover = useMemo(() => {
    if (!cursor || panning || space) return null
    const p = toWorld(view, size, cursor)
    const hit = hitTest(doc, scene, p, slack)
    return { p, hit, spot: target(doc, hit, p, shift) }
  }, [cursor, panning, space, shift, view, size, doc, scene, slack])

  const { tool, draft, flipped } = state
  const overlay = useMemo(() => {
    const { under, over } = selectionShapes(doc, scene, state)
    if (tool === 'line') {
      const style = LINE[draft?.line.type ?? state.newType]
      const points = draft ? [...draft.points, ...(hover ? routeTo(draft.points, hover.spot, flipped) : [])] : []
      if (points.length > 1) {
        over.push({ kind: 'stroke', points, width: style.outline, color: WHITE })
        over.push({ kind: 'stroke', points, width: style.width, color: draft!.line.color })
      }
      if (points.length > 1) for (const id of stationsAlong(doc, points)) over.push(...stationDot(doc.nodes[id], INK))
      for (const p of draft?.points ?? []) over.push(...(p.station ? stationDot(p, INK) : handle(p, draft!.line.color)))
      if (hover) over.push(...(hover.spot.station ? stationDot : handle)(hover.spot, ACCENT))
    } else if (tool === 'station' && hover) {
      const { at, taken } = stationSpot(doc, hover.hit, hover.p)
      over.push(...(taken ? markerRings(scene, taken, ACCENT) : stationDot(at, ACCENT)))
    } else if (tool === 'link' && hover?.hit?.kind === 'node') {
      over.push(...markerRings(scene, hover.hit.id, ACCENT))
    }
    return { under, over }
  }, [doc, scene, state, tool, draft, flipped, hover])

  useEffect(() => renderer?.setLayer('map', scene.shapes), [renderer, scene])
  useEffect(() => {
    renderer?.setLayer('under', overlay.under)
    renderer?.setLayer('over', overlay.over)
  }, [renderer, overlay])
  useEffect(() => {
    if (!renderer || !size.width) return
    const frame = requestAnimationFrame(() => renderer.draw(view, size, devicePixelRatio, state.grid))
    return () => cancelAnimationFrame(frame)
  }, [renderer, scene, overlay, view, size, state.grid])

  useEffect(() => {
    handleRef.current = {
      renderer,
      scene,
      fit: () => setCamera(null),
      zoom: factor => setCamera(zoomAt(view, size, { x: size.width / 2, y: size.height / 2 }, factor))
    }
  }, [handleRef, renderer, scene, view, size])

  useEffect(() => {
    const el = canvas.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const box = el.getBoundingClientRect()
      const lines = e.deltaMode === 1 ? 16 : 1
      setCamera(c => zoomAt(c ?? view, size, { x: e.clientX - box.left, y: e.clientY - box.top }, Math.exp(-e.deltaY * lines * (e.ctrlKey ? 0.01 : 0.0015))))
    }
    // React's own wheel listener is passive and can't stop the page zooming.
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [view, size])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      setShift(e.shiftKey)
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
    ;(document.activeElement as HTMLElement | null)?.blur()
    e.currentTarget.setPointerCapture(e.pointerId)
    // From the first touch the view is yours: no more fitting to the map.
    if (!camera) setCamera(view)
    const at = local(e)
    const p = toWorld(view, size, at)
    if (e.button !== 0 || space) {
      drag.current = { kind: 'pan', from: at, camera: view, moved: false, click: false }
      setPanning(true)
      return
    }
    const hit = hitTest(doc, scene, p, slack)
    if (tool === 'line') {
      addDraftPoint(target(doc, hit, p, e.shiftKey))
      return
    }
    if (tool === 'station') {
      const { at: spot, taken } = stationSpot(doc, hit, p)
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
    set({ selection: hit })
    if (hit?.kind === 'node') {
      const start = doc.nodes[hit.id]
      drag.current = { kind: 'node', id: hit.id, from: p, base: doc, at: start, start, moved: false }
    } else drag.current = { kind: 'pan', from: at, camera: view, moved: false, click: true }
  }

  function move(e: React.PointerEvent) {
    const at = local(e)
    setCursor(at)
    setShift(e.shiftKey)
    const d = drag.current
    if (!d) return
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
    const to = snap({ x: d.start.x + p.x - d.from.x, y: d.start.y + p.y - d.from.y })
    if (to.x === d.at.x && to.y === d.at.y) return
    d.at = to
    // Always from where the drag began, so bends don't pile up along the way.
    set({ preview: moveNode(d.base, d.id, to) })
  }

  function up() {
    const d = drag.current
    drag.current = null
    setPanning(false)
    if (d?.kind !== 'node' || !d.moved) return
    if (d.at.x === d.start.x && d.at.y === d.start.y) {
      set({ preview: null })
      return
    }
    const next = moveNode(d.base, d.id, d.at)
    edit(() => next)
    // Dropped on another node, the two become one and may keep the other's id.
    const landed = Object.values(next.nodes).find(n => n.x === d.at.x && n.y === d.at.y)
    if (landed) set({ selection: { kind: 'node', id: landed.id } })
  }

  function cancel() {
    drag.current = null
    setPanning(false)
    set({ preview: null })
  }

  const cursorStyle = panning ? 'grabbing' : space ? 'grab' : tool === 'select' ? (hover?.hit ? 'pointer' : 'default') : 'crosshair'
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
        onDoubleClick={() => tool === 'line' && finishDraft()}
        onContextMenu={e => e.preventDefault()}
      />
      {failed && <p role="alert" className="absolute inset-0 grid place-items-center bg-white p-8 text-center text-slate-700">{failed}</p>}
    </div>
  )
}
