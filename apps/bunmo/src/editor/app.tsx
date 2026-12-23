import { useEffect, useRef } from 'react'
import { XIcon } from '@phosphor-icons/react'
import MapCanvas, { type CanvasHandle } from './canvas'
import Panel from './panel'
import { deleteSelection, dropDraftPoint, finishDraft, getState, lineLabel, pickTool, save, set, stepHistory, useEditor, type Tool } from './store'
import Toolbar, { saveFile } from './toolbar'

const TOOL_KEYS: Record<string, Tool> = { v: 'select', l: 'line', s: 'station', k: 'link' }

function addingHint({ adding, outline }: ReturnType<typeof useEditor>): string {
  if (adding?.kind === 'icon') return 'Click where the icon goes.'
  if (adding?.kind === 'text') return 'Click where the text goes, then type it in the panel.'
  if (adding?.area === 'connection') return 'Drag a box with its edges on the stations that connect.'
  if (!outline) return adding?.area === 'river' ? 'Click where the river starts.' : 'Click the first corner.'
  return `Click ${adding?.area === 'river' ? 'along the river' : 'the next corner'}. F flips the bend, Backspace steps back, Enter or Esc finishes.`
}

function hintFor(state: ReturnType<typeof useEditor>): string {
  const { tool, draft, linkFrom, selection } = state
  if (tool === 'add') return addingHint(state)
  if (tool === 'line') {
    if (draft) return 'Click to add stations, or Shift+click for a bend. Stations on the way join the line. F flips the corner, Backspace steps back, Enter or Esc finishes.'
    const main = state.history.present.lines.find(l => l.id === state.branchFrom)
    if (main) return `Click where the branch leaves ${lineLabel(main)}, then where its stations go.`
    return selection?.kind === 'line'
      ? 'Click an end of the selected line to extend it, or anywhere else to start a new line.'
      : 'Click the grid or a station to start a line. Follow another line to share its track.'
  }
  if (tool === 'station') return 'Click a line or the empty grid to add a station.'
  if (tool === 'link') return linkFrom ? 'Now click the station to link it to.' : 'Click two stations to join them.'
  if (selection?.kind === 'area') return 'Drag the area to move it, or a corner to reshape it. Delete removes the chosen corner, or the whole area.'
  return 'Drag stations and bends to move them. Drag empty space to pan, scroll to zoom.'
}

export default function App() {
  const state = useEditor()
  const canvas = useRef<CanvasHandle | null>(null)

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey
      const k = e.key.toLowerCase()
      if (mod && k === 's') {
        e.preventDefault()
        saveFile(getState().history.present)
        return
      }
      const field = (e.target as HTMLElement).closest<HTMLElement>('input, textarea, select')
      if (field) {
        // Hands the keyboard back to the map's shortcuts.
        if (k === 'escape') field.blur()
        return
      }
      if (mod && (k === 'z' || k === 'y')) {
        e.preventDefault()
        stepHistory(k === 'y' || e.shiftKey ? 'redo' : 'undo')
        return
      }
      if (mod || e.altKey) return
      const { flipped, grid, addMenu, ...now } = getState()
      const draft = now.draft ?? now.outline
      if (k === 'escape') {
        if (addMenu) set({ addMenu: false })
        else if (draft) finishDraft()
        else set({ selection: null, linkFrom: null, adding: null, tool: 'select' })
      } else if (k === 'enter' && draft) {
        e.preventDefault()
        finishDraft()
      } else if (k === 'delete' || k === 'backspace') {
        e.preventDefault()
        if (draft) dropDraftPoint()
        else deleteSelection()
      } else if (k === 'f' && draft) set({ flipped: !flipped })
      else if (k === 'a') set({ addMenu: !addMenu })
      else if (k === 'g') set({ grid: !grid })
      else if (k === '0') canvas.current?.fit()
      else if (k === '+' || k === '=') canvas.current?.zoom(1.3)
      else if (k === '-') canvas.current?.zoom(1 / 1.3)
      else if (TOOL_KEYS[k]) pickTool(TOOL_KEYS[k])
    }
    window.addEventListener('keydown', key)
    window.addEventListener('pagehide', save)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('pagehide', save)
    }
  }, [])

  return (
    <div className="flex h-dvh text-slate-900">
      <main className="relative min-w-0 flex-1 overflow-hidden">
        <h1 className="sr-only">Bunmo map editor</h1>
        <MapCanvas handleRef={canvas} />
        <Toolbar canvas={canvas} />
        <div className="pointer-events-none absolute inset-x-3 bottom-3 grid justify-items-start gap-2">
          {state.notice && (
            <p role="alert" className="pointer-events-auto flex items-center gap-2 rounded-lg bg-red-700 py-1.5 pl-3 pr-1.5 text-sm text-white shadow-md">
              {state.notice}
              <button type="button" aria-label="Dismiss" className="rounded p-1 hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white" onClick={() => set({ notice: null })}><XIcon size={14} /></button>
            </p>
          )}
          <p className="rounded-lg bg-white/90 px-3 py-1.5 text-sm text-slate-600 shadow-sm ring-1 ring-slate-900/10">{hintFor(state)}</p>
        </div>
      </main>
      <Panel />
    </div>
  )
}
