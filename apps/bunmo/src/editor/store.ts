import { useSyncExternalStore } from 'react'
import { deleteLine, deleteLink, deleteNode, drawLine, startsDiagonal, bendBetween, type DraftPoint } from '../model/edit'
import { parseMap } from '../model/file'
import { begin, commit, redo, undo, type History } from '../model/history'
import { emptyMap, newId, type Line, type LineType, type MapDoc } from '../model/types'
import { PALETTE } from '../scene/style'

export type Tool = 'select' | 'line' | 'station' | 'link'
export type Selection =
  | { kind: 'node', id: string }
  | { kind: 'link', id: string }
  /** `segment` is the stretch that was clicked, for its side-by-side order. */
  | { kind: 'line', id: string, segment?: [string, string] }

export interface EditorState {
  history: History<MapDoc>
  /** Shown instead of the present while something is dragged. */
  preview: MapDoc | null
  tool: Tool
  selection: Selection | null
  draft: { line: Omit<Line, 'path' | 'numbers' | 'skips'>, points: DraftPoint[] } | null
  /** Bend the other way in the next drawn segment. */
  flipped: boolean
  linkFrom: string | null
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
    return { doc: emptyMap(), notice: 'The last map could not be read, so this is a new one.' }
  }
}

const restored = restore()
let state: EditorState = {
  history: begin(restored.doc),
  preview: null,
  tool: restored.doc.lines.length ? 'select' : 'line',
  selection: null,
  draft: null,
  flipped: false,
  linkFrom: null,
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
    set({ notice: 'The browser is out of space, so autosave stopped. Save the map to a file.' })
  }
}

function stillThere(doc: MapDoc, s: Selection | null): Selection | null {
  if (!s) return null
  if (s.kind === 'node') return doc.nodes[s.id] ? s : null
  if (s.kind === 'link') return doc.links.some(l => l.id === s.id) ? s : null
  return doc.lines.some(l => l.id === s.id) ? s : null
}

let lastTag = ''
let lastTime = 0

/** Edits sharing a `tag` in quick succession, like typing a name, undo as one. */
export function edit(change: (doc: MapDoc) => MapDoc, tag = '') {
  const { history } = state
  const next = change(history.present)
  if (next === history.present) return
  const now = Date.now()
  const merge = tag !== '' && tag === lastTag && now - lastTime < 1500 && history.past.length > 0
  lastTag = tag
  lastTime = now
  set({ history: merge ? { ...history, present: next, future: [] } : commit(history, next), preview: null })
}

export function replaceMap(doc: MapDoc) {
  set({ history: commit(state.history, doc), preview: null, draft: null, linkFrom: null, selection: null, tool: doc.lines.length ? 'select' : 'line', notice: null })
}

export function stepHistory(way: 'undo' | 'redo') {
  // Mid-line, undo takes back the last click, not the edit before the line.
  if (state.draft) {
    if (way === 'undo') dropDraftPoint()
    return
  }
  lastTag = ''
  set({ history: (way === 'undo' ? undo : redo)(state.history), preview: null, draft: null, linkFrom: null })
}

export function pickTool(tool: Tool) {
  finishDraft()
  set({ tool, linkFrom: null, flipped: false })
}

/** The points a click at `to` would add, bend included. */
export function routeTo(points: DraftPoint[], to: DraftPoint, flipped: boolean): DraftPoint[] {
  const from = points[points.length - 1]
  if (!from) return [to]
  const diagonal = startsDiagonal(points[points.length - 2] ?? null, from, to)
  const bend = bendBetween(from, to, diagonal !== flipped)
  return bend ? [{ ...bend, auto: true }, to] : [to]
}

function nextLine(doc: MapDoc, type: LineType): Omit<Line, 'path' | 'numbers' | 'skips'> {
  const used = new Set(doc.lines.map(l => l.code))
  const codes = type === 'rail' ? [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'] : Array.from({ length: 99 }, (_, i) => String(i + 1))
  const code = codes.find(c => !used.has(c)) ?? ''
  const colors = new Set(doc.lines.map(l => l.color))
  return {
    id: newId('l'),
    code,
    name: type === 'rail' ? `Line ${code}` : `Corridor ${code}`,
    color: PALETTE.find(c => !colors.has(c)) ?? PALETTE[doc.lines.length % PALETTE.length],
    type,
    badges: 'both'
  }
}

export function addDraftPoint(p: DraftPoint) {
  const { draft, history, selection, newType, flipped } = state
  const doc = history.present
  if (!draft) {
    const selected = selection?.kind === 'line' ? doc.lines.find(l => l.id === selection.id) : undefined
    const ends = selected ? [selected.path[0], selected.path[selected.path.length - 1]].map(id => doc.nodes[id]) : []
    const extending = ends.some(e => e.x === p.x && e.y === p.y)
    set({ draft: { line: extending ? selected! : nextLine(doc, newType), points: [p] }, selection: extending ? selection : null })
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
  const { draft } = state
  if (!draft) return
  const points = draft.points.slice(0, -1)
  while (points.at(-1)?.auto) points.pop()
  set({ draft: points.length ? { ...draft, points } : null })
}

export function finishDraft() {
  const { draft } = state
  if (!draft) return
  set({ draft: null, flipped: false })
  if (draft.points.length < 2) return
  edit(doc => drawLine(doc, draft.line, draft.points))
  set({ selection: { kind: 'line', id: draft.line.id } })
}

export function deleteSelection() {
  const { selection } = state
  if (!selection) return
  edit(doc => selection.kind === 'line'
    ? deleteLine(doc, selection.id)
    : selection.kind === 'link' ? deleteLink(doc, selection.id) : deleteNode(doc, selection.id))
  set({ selection: null })
}
