import { useRef, useState } from 'react'
import {
  ArrowUUpLeftIcon, ArrowUUpRightIcon, CornersOutIcon, CursorIcon, DotsNineIcon, FilePlusIcon,
  FloppyDiskIcon, FolderOpenIcon, ImageIcon, LinkSimpleIcon, MapPinPlusIcon, MinusIcon, PathIcon, PlusIcon, type Icon
} from '@phosphor-icons/react'
import { exportPng, exportSize, fitsCanvas } from '../export'
import { parseMap } from '../model/file'
import { emptyMap } from '../model/types'
import type { CanvasHandle } from './canvas'
import { pickTool, replaceMap, set, stepHistory, useEditor, type Tool } from './store'

const TOOLS: { id: Tool, label: string, key: string, icon: Icon }[] = [
  { id: 'select', label: 'Select', key: 'V', icon: CursorIcon },
  { id: 'line', label: 'Draw line', key: 'L', icon: PathIcon },
  { id: 'station', label: 'Add station', key: 'S', icon: MapPinPlusIcon },
  { id: 'link', label: 'Link stations', key: 'K', icon: LinkSimpleIcon }
]

const GROUP = 'flex rounded-xl bg-white p-1 shadow-md ring-1 ring-slate-900/10'
const BUTTON = 'grid size-9 place-items-center rounded-lg text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-35 disabled:hover:bg-transparent aria-pressed:bg-slate-900 aria-pressed:text-white'

function IconButton({ label, icon: Glyph, ...props }: { label: string, icon: Icon } & React.ComponentProps<'button'>) {
  return <button type="button" title={label} aria-label={label} className={BUTTON} {...props}><Glyph size={20} /></button>
}

export function download(blob: Blob, name: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}

const fileName = (name: string) => name.trim().replace(/[\\/:*?"<>|]+/g, '-') || 'map'

export function saveFile(doc: { name: string }) {
  download(new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }), `${fileName(doc.name)}.json`)
}

function ExportMenu({ canvas }: { canvas: React.RefObject<CanvasHandle | null> }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const { history } = useEditor()

  async function run(scale: number) {
    const { renderer, scene } = canvas.current!
    if (!renderer) return
    setBusy(true)
    try {
      download(await exportPng(renderer, scene, scale), `${fileName(history.present.name)}@${scale}x.png`)
      setOpen(false)
    } catch (e) {
      set({ notice: e instanceof Error ? e.message : 'The image could not be saved' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative" onKeyDown={e => e.key === 'Escape' && setOpen(false)}>
      <IconButton label="Export PNG" icon={ImageIcon} aria-expanded={open} disabled={!history.present.lines.length} onClick={() => setOpen(!open)} />
      {open && (
        <div className="absolute left-0 top-11 w-56 rounded-xl bg-white p-1 shadow-lg ring-1 ring-slate-900/10">
          {[1, 2, 4].map((scale) => {
            const size = canvas.current && exportSize(canvas.current.scene, scale)
            const ok = !!size && fitsCanvas(size)
            return (
              <button
                key={scale}
                type="button"
                disabled={!ok || busy}
                onClick={() => run(scale)}
                className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-40"
              >
                <span className="font-medium">{`PNG ${scale}x`}</span>
                <span className="tabular-nums text-slate-500">{!size ? '' : ok ? `${size.width} × ${size.height}` : 'Too large'}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

export default function Toolbar({ canvas }: { canvas: React.RefObject<CanvasHandle | null> }) {
  const { tool, history, grid } = useEditor()
  const file = useRef<HTMLInputElement>(null)

  async function openFile(f: File | undefined) {
    if (!f) return
    try {
      replaceMap(parseMap(JSON.parse(await f.text())))
      canvas.current?.fit()
    } catch (e) {
      set({ notice: e instanceof SyntaxError ? 'This isn’t a bunmo map file' : (e as Error).message })
    }
  }

  return (
    <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-2 *:pointer-events-auto">
      <div className={GROUP} role="group" aria-label="Tools">
        {TOOLS.map(t => (
          <IconButton key={t.id} label={`${t.label} (${t.key})`} icon={t.icon} aria-pressed={tool === t.id} onClick={() => pickTool(t.id)} />
        ))}
      </div>
      <div className={GROUP} role="group" aria-label="History">
        <IconButton label="Undo (Ctrl+Z)" icon={ArrowUUpLeftIcon} disabled={!history.past.length} onClick={() => stepHistory('undo')} />
        <IconButton label="Redo (Ctrl+Shift+Z)" icon={ArrowUUpRightIcon} disabled={!history.future.length} onClick={() => stepHistory('redo')} />
      </div>
      <div className={GROUP} role="group" aria-label="View">
        <IconButton label="Zoom out (-)" icon={MinusIcon} onClick={() => canvas.current?.zoom(1 / 1.3)} />
        <IconButton label="Zoom in (+)" icon={PlusIcon} onClick={() => canvas.current?.zoom(1.3)} />
        <IconButton label="Fit map (0)" icon={CornersOutIcon} onClick={() => canvas.current?.fit()} />
        <IconButton label="Grid (G)" icon={DotsNineIcon} aria-pressed={grid} onClick={() => set({ grid: !grid })} />
      </div>
      <div className={GROUP} role="group" aria-label="File">
        <IconButton label="New map" icon={FilePlusIcon} onClick={() => replaceMap(emptyMap())} />
        <IconButton label="Open map file" icon={FolderOpenIcon} onClick={() => file.current!.click()} />
        <IconButton label="Save map file (Ctrl+S)" icon={FloppyDiskIcon} onClick={() => saveFile(history.present)} />
        <ExportMenu canvas={canvas} />
        <input
          ref={file}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            void openFile(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </div>
    </div>
  )
}
