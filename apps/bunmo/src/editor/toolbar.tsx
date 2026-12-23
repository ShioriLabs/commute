import { useRef, useState } from 'react'
import {
  ArrowUUpLeftIcon, ArrowUUpRightIcon, CornersOutIcon, CursorIcon, DotsNineIcon, FilePlusIcon,
  FloppyDiskIcon, FolderOpenIcon, ImageIcon, LinkSimpleIcon, MapPinPlusIcon, MinusIcon, PathIcon, PlusIcon, ShapesIcon, type Icon
} from '@phosphor-icons/react'
import { exportPng, exportSize, fitsCanvas } from '../export/png'
import { parseMap } from '../model/file'
import { emptyMap, ICON_NAMES, type MapDoc } from '../model/types'
import type { CanvasHandle } from './canvas'
import { ICON_LABELS } from '../scene/style'
import { MapGlyph } from './icons'
import { pickTool, replaceMap, set, startAdding, stepHistory, useEditor, type Adding, type Tool } from './store'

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

const mapHasContent = ({ nodes, areas, texts, icons }: MapDoc) => Object.keys(nodes).length + areas.length + texts.length + icons.length > 0

export function saveFile(doc: { name: string }) {
  download(new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }), `${fileName(doc.name)}.json`)
}

const ADD: { title: string, items: [string, Adding][] }[] = [
  {
    title: 'Areas',
    items: [
      ['Water', { kind: 'area', area: 'water' }],
      ['River', { kind: 'area', area: 'river' }],
      ['Park', { kind: 'area', area: 'park' }],
      ['Land', { kind: 'area', area: 'land' }],
      ['Connection area', { kind: 'area', area: 'connection' }]
    ]
  },
  {
    title: 'Text',
    items: [
      ['District name', { kind: 'text', style: 'district' }],
      ['Water name', { kind: 'text', style: 'water' }],
      ['Place name', { kind: 'text', style: 'place' }],
      ['Note', { kind: 'text', style: 'note' }]
    ]
  }
]

function AddMenu() {
  const { tool, addMenu } = useEditor()
  return (
    <div className="relative">
      <IconButton label="Add areas, text and icons (A)" icon={ShapesIcon} aria-expanded={addMenu} aria-pressed={tool === 'add'} onClick={() => set({ addMenu: !addMenu })} />
      {addMenu && (
        <div className="absolute left-0 top-11 grid w-72 gap-3 rounded-xl bg-white p-3 shadow-lg ring-1 ring-slate-900/10">
          {ADD.map(({ title, items }) => (
            <div key={title} role="group" aria-label={title}>
              <p className="pb-1 text-xs font-semibold text-slate-500">{title}</p>
              <div className="grid grid-cols-2 gap-1">
                {items.map(([name, adding]) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => startAdding(adding)}
                    className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-left text-sm font-medium hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-blue-600"
                  >
                    {name}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <div role="group" aria-label="Icons">
            <p className="pb-1 text-xs font-semibold text-slate-500">Icons</p>
            <div className="grid grid-cols-6 gap-1">
              {ICON_NAMES.map(icon => (
                <button
                  key={icon}
                  type="button"
                  title={ICON_LABELS[icon]}
                  aria-label={ICON_LABELS[icon]}
                  onClick={() => startAdding({ kind: 'icon', icon })}
                  className="grid aspect-square place-items-center rounded-lg hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-blue-600"
                >
                  <MapGlyph icon={icon} />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

const EXPORT_ROW = 'flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-40'
const VECTORS: ['svg' | 'pdf', string, string][] = [['svg', 'SVG', 'For editing'], ['pdf', 'PDF', 'For printing']]

function ExportMenu({ canvas }: { canvas: React.RefObject<CanvasHandle | null> }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const { history } = useEditor()

  async function run(kind: 'svg' | 'pdf' | number) {
    const { renderer, scene } = canvas.current!
    const { name, sheet } = history.present
    setBusy(true)
    try {
      if (typeof kind === 'number') {
        if (!renderer) return
        download(await exportPng(renderer, scene, kind), `${fileName(name)}@${kind}x.png`)
      } else {
        const { exportVector } = await import('../export/vector')
        download(await exportVector(kind, scene, (sheet.shown && sheet.title.trim()) || name), `${fileName(name)}.${kind}`)
      }
      setOpen(false)
    } catch (e) {
      set({ notice: e instanceof Error ? e.message : 'The map could not be exported' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative" onKeyDown={e => e.key === 'Escape' && setOpen(false)}>
      <IconButton label="Export" icon={ImageIcon} aria-expanded={open} disabled={!mapHasContent(history.present)} onClick={() => setOpen(!open)} />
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
                className={EXPORT_ROW}
              >
                <span className="font-medium">{`PNG ${scale}x`}</span>
                <span className="tabular-nums text-slate-500">{!size ? '' : ok ? `${size.width} × ${size.height}` : 'Too large'}</span>
              </button>
            )
          })}
          {VECTORS.map(([kind, name, use]) => (
            <button key={kind} type="button" disabled={busy} onClick={() => run(kind)} className={EXPORT_ROW}>
              <span className="font-medium">{name}</span>
              <span className="text-slate-500">{use}</span>
            </button>
          ))}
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
        <AddMenu />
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
