import { useSyncExternalStore } from 'react'
import {
  addArea, addIcon, addText, bendBetween, boxBetween, buildScene, closeOutline, deleteCorner, deleteDecor, deleteLine, deleteLineAndStations, deleteLink, deleteNode, drawLine, emptyMap, findCrossings, isClosed, isRail, isStrip, joins, newId, nextStation, PALETTE, parseMap, placeLabels, startsDiagonal, straighten,
  type AreaKind, type Crossing, type DraftPoint, type Hit, type IconName, type Line, type LineType, type MapDoc, type NewLine, type Point, type Scene, type TextStyle
} from '@commute/bunmo-renderer/editor'
import { begin, commit, redo, undo, type History } from './history'

export type Tool = 'select' | 'line' | 'station' | 'link' | 'add'
/** What the Add tool puts on the map. */
export type Adding =
  | { kind: 'area', area: AreaKind }
  | { kind: 'text', style: TextStyle }
  | { kind: 'icon', icon: IconName }
export type Selection =
  /** `along` is the line being followed while its stations are deleted one by one. */
  | { kind: 'node', id: string, along?: string }
  | { kind: 'link', id: string }
  /** `segment` is the stretch that was clicked, for its side-by-side order. */
  | { kind: 'line', id: string, segment?: [string, string] }
  | { kind: 'area', id: string, corner?: number }
  | { kind: 'text' | 'icon', id: string }

export interface EditorState {
  history: History<MapDoc>
  /** Shown instead of the present while something is dragged. */
  preview: MapDoc | null
  tool: Tool
  selection: Selection | null
  draft: { line: NewLine, points: DraftPoint[] } | null
  adding: Adding | null
  /** Corners of the area being drawn. */
  outline: DraftPoint[] | null
  addMenu: boolean
  /** Text just added, whose placeholder is there to be typed over. */
  freshText: string | null
  /** Bend the other way in the next drawn segment. */
  flipped: boolean
  linkFrom: string | null
  /** The line the next one drawn will branch from. */
  branchFrom: string | null
  newType: LineType
  grid: boolean
  notice: string | null
}

const STORAGE = 'bunmo:map'

function restore(): { doc: MapDoc, notice: string | null } {
  const saved = localStorage.getItem(STORAGE)
  if (!saved) return { doc: emptyMap(), notice: null }
  try {
    return { doc: parseMap(JSON.parse(saved)), notice: null }
  } catch {
    // Autosave is about to overwrite it, so keep a copy.
    localStorage.setItem(`${STORAGE}:unreadable`, saved)
    return { doc: emptyMap(), notice: 'The last map could not be read, so this is a new one' }
  }
}

const restored = restore()
let state: EditorState = {
  history: begin(restored.doc),
  preview: null,
  tool: restored.doc.lines.length ? 'select' : 'line',
  selection: null,
  draft: null,
  adding: null,
  outline: null,
  addMenu: false,
  freshText: null,
  flipped: false,
  linkFrom: null,
  branchFrom: null,
  newType: 'rail',
  grid: true,
  notice: restored.notice
}

const listeners = new Set<() => void>()
let saveTimer = 0

export function getState(): EditorState {
  return state
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useEditor(): EditorState {
  return useSyncExternalStore(subscribe, getState)
}

export function shownDoc(s: EditorState): MapDoc {
  return s.preview ?? s.history.present
}

/** Remembers answers, so the canvas and the panel don't both work them out. */
function remembered<K extends object, T>(known: WeakMap<K, T>, key: K, work: () => T): T {
  if (!known.has(key)) known.set(key, work())
  return known.get(key)!
}

const scenes = new WeakMap<MapDoc, Scene>()
const crossed = new WeakMap<Scene['lines'], Crossing[]>()
export const sceneOf = (doc: MapDoc) => remembered(scenes, doc, () => buildScene(doc))
/** By where the track lies, which a new name doesn't change. */
export function crossingsOf(doc: MapDoc) {
  const scene = sceneOf(doc)
  return remembered(crossed, scene.lines, () => findCrossings(doc, scene))
}

export function set(change: Partial<EditorState>) {
  const before = state.history.present
  state = { ...state, ...change }
  if (state.history.present !== before) {
    state.selection = stillThere(state.history.present, state.selection)
    clearTimeout(saveTimer)
    saveTimer = window.setTimeout(save, 300)
  }
  for (const listener of listeners) listener()
}

export function save() {
  clearTimeout(saveTimer)
  try {
    localStorage.setItem(STORAGE, JSON.stringify(state.history.present))
  } catch {
    set({ notice: 'Autosave stopped because the browser is out of space, so save the map to a file' })
  }
}

/** Whether a drag moves this instead of the map: only once it's selected, or is a bend of the selected line. */
export function canDrag(doc: MapDoc, s: Selection | null, hit: Hit | null): boolean {
  if (!s || !hit || hit.kind === 'line' || hit.kind === 'link') return false
  if (s.kind === 'line') return hit.kind === 'node' && !doc.nodes[hit.id].station && !!doc.lines.find(l => l.id === s.id)?.path.includes(hit.id)
  return s.kind === hit.kind && s.id === hit.id
}

/** Whether the selected line can be pulled off its track here, away from another line. */
export function canDetach(doc: MapDoc, s: Selection | null, hit: Hit | null): hit is Extract<Hit, { kind: 'node' }> {
  if (s?.kind !== 'line' || hit?.kind !== 'node') return false
  const on = doc.lines.filter(l => l.path.includes(hit.id))
  return on.length > 1 && on.some(l => l.id === s.id)
}

function stillThere(doc: MapDoc, s: Selection | null): Selection | null {
  if (!s) return null
  if (s.kind === 'node') return doc.nodes[s.id] ? s : null
  if (s.kind === 'link') return doc.links.some(l => l.id === s.id) ? s : null
  if (s.kind === 'line') return doc.lines.some(l => l.id === s.id) ? s : null
  if (s.kind !== 'area') return (s.kind === 'text' ? doc.texts : doc.icons).some(i => i.id === s.id) ? s : null
  const area = doc.areas.find(a => a.id === s.id)
  return !area ? null : s.corner !== undefined && s.corner >= area.points.length ? { kind: 'area', id: s.id } : s
}

let lastTag = ''
let lastTime = 0

/** Edits sharing a `tag` in quick succession, like typing a name, undo as one. */
export function edit(change: (doc: MapDoc) => MapDoc, tag = '') {
  const { history } = state
  const changed = change(history.present)
  if (changed === history.present) return
  const next = placeLabels(changed)
  const now = Date.now()
  const merge = tag !== '' && tag === lastTag && now - lastTime < 1500 && history.past.length > 0
  lastTag = tag
  lastTime = now
  set({ history: merge ? { ...history, present: next, future: [] } : commit(history, next), preview: null })
}

/** Maps as they were last saved to a file or opened, so there's nothing to lose. */
export const kept = new WeakSet<MapDoc>()

export function replaceMap(doc: MapDoc) {
  set({ history: commit(state.history, doc), branchFrom: null, preview: null, draft: null, adding: null, outline: null, linkFrom: null, selection: null, tool: doc.lines.length ? 'select' : 'line', notice: null })
}

export function stepHistory(way: 'undo' | 'redo') {
  // Mid-line, undo takes back the last click, not the edit before the line.
  if (state.draft || state.outline) {
    if (way === 'undo') dropDraftPoint()
    return
  }
  lastTag = ''
  set({ history: (way === 'undo' ? undo : redo)(state.history), preview: null, draft: null, linkFrom: null })
}

export function pickTool(tool: Tool) {
  finishDraft()
  set({ tool, linkFrom: null, branchFrom: null, flipped: false, adding: null, addMenu: false })
}

export function startBranch(of: string) {
  pickTool('line')
  set({ branchFrom: of, selection: null })
}

export function startAdding(adding: Adding) {
  pickTool('add')
  set({ adding, selection: null })
}

export function addOutlinePoint(p: Point) {
  const { outline, adding, flipped } = state
  if (!outline) {
    set({ outline: [p] })
    return
  }
  const last = outline[outline.length - 1]
  const closes = outline[0].x === p.x && outline[0].y === p.y && adding?.kind === 'area'
  if (closes && isStrip(adding.area)) finishOutline(outline, true)
  else if (closes || (last.x === p.x && last.y === p.y)) finishDraft()
  else set({ outline: [...outline, ...routeTo(outline, p, flipped)], flipped: false })
}

function finishOutline(points: DraftPoint[], ring = false) {
  const { adding } = state
  set({ outline: null, flipped: false })
  if (adding?.kind !== 'area') return
  const strip = isStrip(adding.area)
  const corners = strip && !ring ? straighten(points, false) : closeOutline(points)
  if (corners.length >= (strip && !ring ? 2 : 3)) putArea(adding.area, ring ? [...corners, corners[0]] : corners)
}

function putArea(kind: AreaKind, points: Point[]) {
  const added = addArea(state.history.present, { kind, points })
  edit(() => added.doc)
  set({ tool: 'select', adding: null, selection: { kind: 'area', id: added.id } })
}

export function putBox(a: Point, b: Point) {
  if (a.x !== b.x && a.y !== b.y) putArea('connection', boxBetween(a, b))
}

export const PLACEHOLDER: Record<TextStyle, string> = { district: 'District', water: 'Water', place: 'Place', note: 'Planned' }

export function putDecor(at: Point) {
  const { adding, history: { present } } = state
  if (adding?.kind === 'text') {
    const added = addText(present, at, adding.style, PLACEHOLDER[adding.style])
    edit(() => added.doc)
    set({ tool: 'select', adding: null, selection: { kind: 'text', id: added.id }, freshText: added.id })
  } else if (adding?.kind === 'icon') {
    const added = addIcon(present, at, adding.icon)
    edit(() => added.doc)
    set({ tool: 'select', adding: null, selection: { kind: 'icon', id: added.id } })
  }
}

/** The points a click at `to` would add, bend included. */
export function routeTo(points: DraftPoint[], to: DraftPoint, flipped: boolean): DraftPoint[] {
  const from = points[points.length - 1]
  if (!from) return [to]
  const diagonal = startsDiagonal(points[points.length - 2] ?? null, from, to)
  const bend = bendBetween(from, to, diagonal !== flipped)
  return bend ? [{ ...bend, auto: true }, to] : [to]
}

/** The grey FDTJ gives Whoosh. It has no code there either. */
const HIGHSPEED_COLOR = '#B0B4B5'

function nextLine(doc: MapDoc, type: LineType): NewLine {
  const used = new Set(doc.lines.map(l => l.code))
  if (type === 'highspeed') return { id: newId('l'), code: '', name: 'High-speed line', color: HIGHSPEED_COLOR, type, badges: 'none' }
  const codes = isRail(type) ? [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'] : Array.from({ length: 99 }, (_, i) => String(i + 1))
  const code = codes.find(c => !used.has(c)) ?? ''
  const colors = new Set(doc.lines.map(l => l.color))
  return {
    id: newId('l'),
    code,
    name: isRail(type) ? `Line ${code}` : type === 'bus' ? `Route ${code}` : `Corridor ${code}`,
    color: PALETTE.find(c => !colors.has(c)) ?? PALETTE[doc.lines.length % PALETTE.length],
    type,
    badges: 'both'
  }
}

function nextBranch({ id, code, name, color, type }: Line): NewLine {
  return { id: newId('l'), code, name: `${name} branch`, color, type, badges: 'both', branchOf: id }
}

/** The line that drawing from here carries on: the selected one, or the only one here, at a free end. */
export function lineToExtend({ selection, branchFrom, history: { present: doc } }: EditorState, p: Point): Line | undefined {
  if (branchFrom) return undefined
  const endsHere = (line: Line) => !isClosed(line) && [line.path[0], line.path[line.path.length - 1]].some(id => !(line.branchOf && joins(doc, line, id)) && doc.nodes[id].x === p.x && doc.nodes[id].y === p.y)
  const selected = selection?.kind === 'line' && doc.lines.find(l => l.id === selection.id)
  if (selected && endsHere(selected)) return selected
  const here = doc.lines.filter(l => l.path.some(id => doc.nodes[id].x === p.x && doc.nodes[id].y === p.y))
  return here.length === 1 && endsHere(here[0]) ? here[0] : undefined
}

/** `fresh` starts a new line even where one could be carried on. */
export function addDraftPoint(p: DraftPoint, fresh = false) {
  const { draft, history, newType, flipped, branchFrom } = state
  const doc = history.present
  if (!draft) {
    const main = doc.lines.find(l => l.id === branchFrom)
    const extended = fresh ? undefined : lineToExtend(state, p)
    set({ draft: { line: extended ?? (main ? nextBranch(main) : nextLine(doc, newType)), points: [p] }, selection: extended ? { kind: 'line', id: extended.id } : null })
    return
  }
  const last = draft.points[draft.points.length - 1]
  if (last.x === p.x && last.y === p.y) {
    if (p.station && !last.station) set({ draft: { ...draft, points: [...draft.points.slice(0, -1), p] } })
    else finishDraft()
    return
  }
  const first = draft.points[0]
  const closes = first.x === p.x && first.y === p.y
  const points = [...draft.points, ...routeTo(draft.points, closes ? first : p, flipped)]
  set({ draft: { ...draft, points }, flipped: false })
  if (closes) finishDraft()
}

export function dropDraftPoint() {
  const { draft, outline } = state
  const points = (draft?.points ?? outline ?? []).slice(0, -1)
  while (points.at(-1)?.auto) points.pop()
  if (outline) set({ outline: points.length ? points : null })
  else if (draft) set({ draft: points.length ? { ...draft, points } : null })
}

export function finishDraft() {
  const { draft, outline } = state
  if (outline) finishOutline(outline)
  if (!draft) return
  set({ draft: null, flipped: false })
  if (draft.points.length < 2) return
  edit(doc => drawLine(doc, draft.line, draft.points))
  const drawn = state.history.present.lines.find(l => l.id === draft.line.id)
  set({ selection: drawn ? { kind: 'line', id: drawn.id } : null, branchFrom: null })
  if (!draft.line.branchOf || drawn?.branchOf) return
  set({
    notice: drawn
      ? `That doesn't touch ${lineLabel(draft.line)}, so it's a line of its own until you move an end onto it and pick it under Branch of`
      : `That only follows ${lineLabel(draft.line)}, so there was nothing to add`
  })
}

export const lineLabel = ({ code, name }: Pick<Line, 'code' | 'name'>) => code || name || 'the line'

/** `next` moves on to the next station along the line. */
export function deleteSelection({ next = false } = {}) {
  const { selection } = state
  if (!selection) return
  const following = next && selection.kind === 'node' ? nextStation(state.history.present, selection.id, selection.along) : null
  const { id } = selection
  const corner = selection.kind === 'area' ? selection.corner : undefined
  edit((doc) => {
    if (selection.kind === 'line') return deleteLine(doc, id)
    if (selection.kind === 'link') return deleteLink(doc, id)
    if (selection.kind === 'node') return deleteNode(doc, id)
    return corner === undefined ? deleteDecor(doc, { kind: selection.kind, id }) : deleteCorner(doc, id, corner)
  })
  const after: Selection | null = following
    ? { kind: 'node', id: following.id, along: following.line }
    : corner === undefined ? null : { kind: 'area', id }
  set({ selection: stillThere(state.history.present, after) })
}

export function deleteWithStations(line: string) {
  edit(doc => deleteLineAndStations(doc, line))
  set({ selection: null })
}
