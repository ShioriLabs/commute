import { useEffect, useRef } from 'react'
import MapCanvas, { type CanvasHandle } from './canvas'
import Panel from './panel'
import SmallScreen from './small-screen'
import { deleteSelection, dropDraftPoint, finishDraft, getState, pickTool, save, set, stepHistory, useEditor, type Tool } from './store'
import Toolbar, { saveFile } from './toolbar'

const TOOL_KEYS: Record<string, Tool> = { v: 'select', l: 'line', s: 'station', k: 'link' }

export default function App() {
  const canvas = useRef<CanvasHandle | null>(null)
  const name = useEditor().history.present.name.trim()

  useEffect(() => {
    document.title = name ? `${name} - bunmo!` : 'bunmo!'
  }, [name])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // About has the keyboard while it's open.
      if (document.querySelector('dialog[open]')) return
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
        // One press, one deletion, so holding the key can't clear a whole line.
        else if (!e.repeat) {
          deleteSelection({ next: true })
          const { selection } = getState()
          if (selection?.kind === 'node') canvas.current?.reveal(selection.id)
        }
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
    <div className="relative h-dvh overflow-hidden text-slate-900">
      <SmallScreen />
      {/* Hidden, not removed, so the canvas keeps its size and the map survives a resize. */}
      <main className="cramped:invisible">
        <h1 className="sr-only">bunmo! map editor</h1>
        <MapCanvas handleRef={canvas} />
        <Toolbar canvas={canvas} />
      </main>
      <div className="cramped:invisible"><Panel canvas={canvas} /></div>
    </div>
  )
}
