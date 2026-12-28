import { useRef, useState } from 'react'
import {
  ArrowUUpLeftIcon, ArrowUUpRightIcon, CornersOutIcon, CursorIcon, DotsNineIcon, FilePlusIcon,
  FloppyDiskIcon, FolderOpenIcon, ImageIcon, LinkSimpleIcon, MapPinPlusIcon, MinusIcon, PathIcon, PlusIcon, ShapesIcon, type Icon
} from '@phosphor-icons/react'
import { emptyMap, ICON_LABELS, ICON_NAMES, parseMap, type MapDoc } from '@commute/bunmo-renderer/editor'
import { exportPng, exportSize, exportVector, fitsCanvas } from '@commute/bunmo-renderer/export'
import About from './about'
import type { CanvasHandle } from './canvas'
import { MapGlyph } from './icons'
import { BUTTON as PLAIN, FLOATING } from './ui'
import { getState, kept, pickTool, replaceMap, set, startAdding, stepHistory, useEditor, type Adding, type Tool } from './store'

const TOOLS: { id: Tool, label: string, key: string, icon: Icon }[] = [
  { id: 'select', label: 'Select', key: 'V', icon: CursorIcon },
  { id: 'line', label: 'Draw Line', key: 'L', icon: PathIcon },
  { id: 'station', label: 'Add Station', key: 'S', icon: MapPinPlusIcon },
  { id: 'link', label: 'Link Stations', key: 'K', icon: LinkSimpleIcon }
]

const GROUP = `${FLOATING} flex gap-0.5 p-1.5`
const BUTTON = 'grid size-10 place-items-center rounded-xl text-slate-700 transition-[background-color,scale] duration-150 ease-ios-spring enabled:hover:bg-stone-100 enabled:active:scale-95 disabled:opacity-35'
const TOOL = 'aria-pressed:bg-brand aria-pressed:text-slate-900 aria-pressed:hover:bg-brand'
const TOGGLE = 'aria-pressed:bg-highlight aria-pressed:text-deep aria-expanded:bg-stone-100'

function IconButton({ label, icon: Glyph, tool, ...props }: { label: string, icon: Icon, tool?: boolean } & React.ComponentProps<'button'>) {
  return <button type="button" title={label} aria-label={label} className={`${BUTTON} ${tool ? TOOL : TOGGLE}`} {...props}><Glyph weight="bold" size={20} /></button>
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

export function saveFile(doc: MapDoc) {
  kept.add(doc)
  download(new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }), `${fileName(doc.name)}.bunmofile`)
}

/** A map about to replace the current one. */
interface Replacement {
  title: string
  verb: string
  replace: () => void
}

/** Not inline, or every render would open it again. */
const openOnMount = (dialog: HTMLDialogElement | null) => dialog?.showModal()

/** Undo only brings the old map back until the page closes. */
function ReplaceDialog({ title, verb, replace, onClose }: Replacement & { onClose: () => void }) {
  const { present } = useEditor().history
  return (
    <dialog
      ref={openOnMount}
      aria-labelledby="replace-title"
      aria-describedby="replace-about"
      onClose={onClose}
      // The padding is inside, so only the backdrop hits the dialog itself.
      onClick={e => e.target === e.currentTarget && e.currentTarget.close()}
      className="m-auto w-sm max-w-[calc(100vw-3rem)] rounded-3xl bg-white text-slate-900 shadow-lg backdrop:bg-slate-900/30"
    >
      <form method="dialog" className="grid gap-5 p-6">
        <div className="grid gap-1.5">
          <h2 id="replace-title" className="text-xl font-extrabold wrap-anywhere">{title}</h2>
          <p id="replace-about" className="text-sm leading-relaxed wrap-anywhere text-slate-600">
            {'Unsaved changes on '}
            <strong className="font-bold text-slate-800">{present.name.trim() || 'this map'}</strong>
            {' will be lost'}
          </p>
        </div>
        <div className="grid gap-2">
          <button
            onClick={() => {
              saveFile(present)
              replace()
            }}
            className={`${PLAIN} border-transparent! bg-brand! text-slate-900!`}
          >
            {`Save File and ${verb}`}
          </button>
          <button onClick={replace} className={PLAIN}>{`${verb} Without Saving`}</button>
          <button className={PLAIN}>Cancel</button>
        </div>
      </form>
    </dialog>
  )
}

const ADD: { title: string, items: [string, Adding][] }[] = [
  {
    title: 'Areas',
    items: [
      ['Water', { kind: 'area', area: 'water' }],
      ['River', { kind: 'area', area: 'river' }],
      ['Park', { kind: 'area', area: 'park' }],
      ['Countryside', { kind: 'area', area: 'countryside' }],
      ['Land', { kind: 'area', area: 'land' }],
      ['Landmark area', { kind: 'area', area: 'landmark' }],
      ['Airport area', { kind: 'area', area: 'airport' }],
      ['City border', { kind: 'area', area: 'border' }],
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
      <IconButton tool label="Add Item (A)" icon={ShapesIcon} aria-expanded={addMenu} aria-pressed={tool === 'add'} onClick={() => set({ addMenu: !addMenu })} />
      {addMenu && (
        <div className="menu-in absolute -left-1.5 top-13 grid w-80 gap-4 rounded-2xl bg-white p-4 shadow-lg">
          {ADD.map(({ title, items }) => (
            <div key={title} role="group" aria-label={title}>
              <p className="pb-2 text-sm font-semibold text-slate-600">{title}</p>
              <div className="grid grid-cols-2 gap-1.5">
                {items.map(([name, adding]) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => startAdding(adding)}
                    className="rounded-xl bg-stone-100 px-3 py-2 text-left text-sm font-bold text-slate-800 hover:bg-stone-200/70"
                  >
                    {name}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <div role="group" aria-label="Icons">
            <p className="pb-2 text-sm font-semibold text-slate-600">Icons</p>
            <div className="grid grid-cols-6 gap-1">
              {ICON_NAMES.map(icon => (
                <button
                  key={icon}
                  type="button"
                  title={ICON_LABELS[icon]}
                  aria-label={ICON_LABELS[icon]}
                  onClick={() => startAdding({ kind: 'icon', icon })}
                  className="grid aspect-square place-items-center rounded-xl hover:bg-stone-100"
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

const EXPORT_ROW = 'flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-sm text-slate-800 enabled:hover:bg-stone-100 disabled:opacity-40'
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
        download(await exportVector(kind, scene, (sheet.shown && sheet.title.trim()) || name), `${fileName(name)}.${kind}`)
      }
      setOpen(false)
    } catch (e) {
      set({ notice: e instanceof Error ? e.message : typeof kind === 'number' ? 'Export failed, try a smaller size' : 'Export failed, try again' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative" onKeyDown={e => e.key === 'Escape' && setOpen(false)}>
      <IconButton label="Export" icon={ImageIcon} aria-expanded={open} disabled={!mapHasContent(history.present)} onClick={() => setOpen(!open)} />
      {open && (
        <div className="menu-in absolute -left-1.5 top-13 w-60 rounded-2xl bg-white p-1.5 shadow-lg">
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
                <span className="font-bold">{`PNG ${scale}x`}</span>
                <span className="tabular-nums text-slate-600">{!size ? '' : ok ? `${size.width} × ${size.height}` : 'Too large'}</span>
              </button>
            )
          })}
          {VECTORS.map(([kind, name, use]) => (
            <button key={kind} type="button" disabled={busy} onClick={() => run(kind)} className={EXPORT_ROW}>
              <span className="font-bold">{name}</span>
              <span className="text-slate-600">{use}</span>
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
  const [replacement, setReplacement] = useState<Replacement | null>(null)

  function ask(next: Replacement) {
    const { present } = getState().history
    if (mapHasContent(present) && !kept.has(present)) setReplacement(next)
    else next.replace()
  }

  async function openFile(f: File | undefined) {
    if (!f) return
    try {
      const doc = parseMap(JSON.parse(await f.text()))
      kept.add(doc)
      ask({
        title: `Open ${doc.name.trim() || 'this map'}?`,
        verb: 'Open',
        replace: () => {
          replaceMap(doc)
          canvas.current?.fit()
        }
      })
    } catch (e) {
      set({ notice: e instanceof SyntaxError ? 'This isn’t a bunmo! map file' : (e as Error).message })
    }
  }

  return (
    <div className="pointer-events-none absolute left-3 right-90 top-3 flex flex-wrap gap-2 *:pointer-events-auto">
      <About />
      <div className={GROUP} role="group" aria-label="File">
        <IconButton label="Create Map" icon={FilePlusIcon} onClick={() => ask({ title: 'Create a new map?', verb: 'Create', replace: () => replaceMap(emptyMap()) })} />
        <IconButton label="Open Map File" icon={FolderOpenIcon} onClick={() => file.current!.click()} />
        <IconButton label="Save Map File (Ctrl+S)" icon={FloppyDiskIcon} onClick={() => saveFile(history.present)} />
        <ExportMenu canvas={canvas} />
        <input
          ref={file}
          type="file"
          accept=".bunmofile,.json,application/json"
          hidden
          onChange={(e) => {
            void openFile(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        {replacement && <ReplaceDialog {...replacement} onClose={() => setReplacement(null)} />}
      </div>
      <div className={GROUP} role="group" aria-label="Tools">
        {TOOLS.map(t => (
          <IconButton key={t.id} tool label={`${t.label} (${t.key})`} icon={t.icon} aria-pressed={tool === t.id} onClick={() => pickTool(t.id)} />
        ))}
        <AddMenu />
      </div>
      <div className={GROUP} role="group" aria-label="History">
        <IconButton label="Undo (Ctrl+Z)" icon={ArrowUUpLeftIcon} disabled={!history.past.length} onClick={() => stepHistory('undo')} />
        <IconButton label="Redo (Ctrl+Shift+Z)" icon={ArrowUUpRightIcon} disabled={!history.future.length} onClick={() => stepHistory('redo')} />
      </div>
      <div className={GROUP} role="group" aria-label="View">
        <IconButton label="Zoom Out (-)" icon={MinusIcon} onClick={() => canvas.current?.zoom(1 / 1.3)} />
        <IconButton label="Zoom In (+)" icon={PlusIcon} onClick={() => canvas.current?.zoom(1.3)} />
        <IconButton label="Fit Map (0)" icon={CornersOutIcon} onClick={() => canvas.current?.fit()} />
        <IconButton label="Toggle Grid (G)" icon={DotsNineIcon} aria-pressed={grid} onClick={() => set({ grid: !grid })} />
      </div>
    </div>
  )
}
