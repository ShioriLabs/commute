import { ArrowsOutCardinalIcon, MouseLeftClickIcon, MouseRightClickIcon, MouseScrollIcon, XIcon, type Icon } from '@phosphor-icons/react'
import type { DraftPoint, Hit, MapDoc } from '@commute/bunmo-renderer/editor'
import { canDetach, canDrag, lineLabel, lineToExtend, set, type EditorState, type Selection } from './store'
import { FLOATING } from './ui'

/** What the pointer is over, or would do. */
export interface Pointer {
  hit: Hit | null
  /** Where a click would put the next point of a line. */
  spot: DraftPoint
  /** The station already where a new one would go. */
  taken?: string
  /** A handle of the selected area. */
  handle?: 'corner' | 'middle'
}
export interface PointerState {
  pointer: Pointer | null
  space: boolean
  boxing: boolean
}

type Input = 'click' | 'drag' | 'release' | 'right-drag' | 'scroll' | 'Space' | 'Shift' | 'Alt' | 'Enter' | 'Esc' | 'Backspace' | 'Del' | 'A' | 'F' | 'L'
type Prompt = [inputs: Input[], action: string]

const samePlace = (a: DraftPoint, b: DraftPoint) => a.x === b.x && a.y === b.y

function nameOf(doc: MapDoc, id: string): string {
  return doc.nodes[id]?.station?.name.replace(/\s+/g, ' ').trim() || 'Station'
}

const PAN: Prompt = [['right-drag'], 'Pan Map']
const HALVES: Prompt = [['Shift'], 'Use Half Grid']
const LEAVE: Prompt = [['Esc'], 'Exit Tool']

/** Shared by lines and areas while they're drawn. */
const DRAWING: Prompt[] = [[['F'], 'Flip Corner'], [['Backspace'], 'Undo Point'], [['Enter'], 'Finish']]

function drawingLine(doc: MapDoc, points: DraftPoint[], pointer: Pointer | null): Prompt[] {
  const spot = pointer?.spot
  const last = points[points.length - 1]
  const at = spot && Object.values(doc.nodes).find(n => n.station && samePlace({ ...n, station: true }, spot))
  let click = 'Add Station'
  if (spot && samePlace(last, spot)) click = spot.station && !last.station ? 'Make Station' : 'Finish'
  else if (spot && samePlace(points[0], spot)) click = 'Close Loop'
  else if (at) click = `Stop at ${nameOf(doc, at.id)}`
  else if (spot && !spot.station) click = 'Add Bend'
  const bend: Prompt = [['Shift', 'click'], 'Add Bend']
  return click === bend[1] ? [bend, ...DRAWING] : [[['click'], click], bend, ...DRAWING]
}

function startingLine(state: EditorState, doc: MapDoc, pointer: Pointer | null): Prompt[] {
  const main = doc.lines.find(l => l.id === state.branchFrom)
  const on = pointer?.hit?.kind === 'node' && doc.nodes[pointer.hit.id].station ? nameOf(doc, pointer.hit.id) : null
  let click = on ? `Start at ${on}` : 'Start Line'
  if (main) click = on && pointer?.hit && main.path.includes(pointer.hit.id) ? `Branch at ${on}` : `Pick Junction on ${lineLabel(main)}`
  const extended = pointer && lineToExtend(state, pointer.spot)
  if (extended) return [[['click'], `Extend ${extended.name || lineLabel(extended)}`], [['Alt', 'click'], 'Start Line'], PAN, LEAVE]
  return [[['click'], click], PAN, LEAVE]
}

function adding({ adding, outline }: EditorState, { pointer, boxing }: PointerState): Prompt[] {
  if (adding?.kind === 'icon') return [[['click'], 'Place Icon'], PAN, LEAVE]
  if (adding?.kind === 'text') return [[['click'], 'Place Text'], PAN, LEAVE]
  if (adding?.area === 'connection') return boxing ? [[['release'], 'Finish Box'], HALVES] : [[['drag'], 'Draw Box Around Stations'], HALVES, PAN, LEAVE]
  const name = adding?.area === 'river' ? 'River' : adding?.area === 'border' ? 'Border' : null
  if (!outline) return [[['click'], `Start ${name ?? 'Area'}`], HALVES, PAN, LEAVE]
  const spot = pointer?.spot
  const closes = spot && (samePlace(outline[outline.length - 1], spot) || samePlace(outline[0], spot))
  return [[['click'], closes ? 'Finish' : name ? `Extend ${name}` : 'Add Corner'], HALVES, ...DRAWING]
}

const KINDS: Record<Selection['kind'], string> = { node: 'Station', line: 'Line', link: 'Link', area: 'Area', text: 'Text', icon: 'Icon' }

function selecting({ selection }: EditorState, doc: MapDoc, pointer: Pointer | null): Prompt[] {
  const hit = pointer?.hit
  const chosen = !!hit && selection?.kind === hit.kind && selection.id === hit.id
  const pan: Prompt = [['drag'], 'Pan Map']
  const pointed: Prompt[] = []
  if (pointer?.handle) pointed.push([['drag'], pointer.handle === 'corner' ? 'Move Corner' : 'Add Corner'])
  else if (hit?.kind === 'node') {
    const { station } = doc.nodes[hit.id]
    if (!chosen) pointed.push([['click'], station ? `Select ${nameOf(doc, hit.id)}` : 'Select Bend'])
    pointed.push(canDrag(doc, selection, hit) ? [['drag'], station ? 'Move Station' : 'Move Bend'] : pan)
    if (canDetach(doc, selection, hit)) pointed.push([['Alt', 'drag'], 'Detach Line'])
  } else if (hit?.kind === 'line') {
    pointed.push([['click'], chosen ? 'Select Stretch' : `Select ${doc.lines.find(l => l.id === hit.id)?.name || 'Line'}`], pan)
  } else if (hit?.kind === 'link') {
    if (!chosen) pointed.push([['click'], 'Select Link'])
    pointed.push(pan)
  } else if (hit?.kind === 'area') {
    pointed.push(...(chosen ? [[['drag'], 'Move Area']] : [[['click'], 'Select Area'], pan]) as Prompt[])
  } else if (hit) {
    if (!chosen) pointed.push([['click'], `Select ${hit.kind === 'text' ? 'Text' : 'Icon'}`])
    pointed.push(chosen ? [['drag'], `Move ${hit.kind === 'text' ? 'Text' : 'Icon'}`] : pan)
  } else pointed.push(pan)

  if (!selection) return [...pointed, [['scroll'], 'Zoom'], [['L'], 'Draw Line'], [['A'], 'Add Item']]
  const corner = selection.kind === 'area' && selection.corner !== undefined
  return [
    ...pointed,
    ...(selection.kind === 'line' ? [[['L'], 'Extend Line']] as Prompt[] : []),
    [['Del'], corner ? 'Delete Corner' : `Delete ${selection.kind === 'node' && !doc.nodes[selection.id].station ? 'Bend' : KINDS[selection.kind]}`],
    [['Esc'], 'Deselect']
  ]
}

function promptsFor(state: EditorState, now: PointerState): Prompt[] {
  const { tool, draft, linkFrom, history: { present: doc } } = state
  const { pointer } = now
  if (state.addMenu) return [[['click'], 'Pick Item'], [['Esc'], 'Close']]
  if (state.preview) return [[['release'], 'Drop'], ...(state.selection?.kind === 'node' || state.selection?.kind === 'area' ? [HALVES] : [])]
  if (now.space) return [[['drag'], 'Pan Map']]
  if (tool === 'add') return adding(state, now)
  if (tool === 'line') return draft ? drawingLine(doc, draft.points, pointer) : startingLine(state, doc, pointer)
  if (tool === 'station') {
    return [[['click'], pointer?.taken ? `Select ${nameOf(doc, pointer.taken)}` : pointer?.hit?.kind === 'line' ? 'Add Station to Line' : 'Add Station'], HALVES, PAN, LEAVE]
  }
  if (tool === 'link') {
    const on = pointer?.hit?.kind === 'node' && doc.nodes[pointer.hit.id].station ? pointer.hit.id : null
    if (!linkFrom) return [[['click'], on ? `Link from ${nameOf(doc, on)}` : 'Pick First Station'], PAN, LEAVE]
    return [[['click'], on && on !== linkFrom ? `Link to ${nameOf(doc, on)}` : !pointer ? 'Pick Second Station' : 'Cancel Link'], PAN, LEAVE]
  }
  return selecting(state, doc, pointer)
}

const MOUSE: Partial<Record<Input, { label: string, icon: Icon, drag?: boolean }>> = {
  'click': { label: 'Click', icon: MouseLeftClickIcon },
  'release': { label: 'Release', icon: MouseLeftClickIcon },
  'drag': { label: 'Drag', icon: MouseLeftClickIcon, drag: true },
  'right-drag': { label: 'Right drag', icon: MouseRightClickIcon, drag: true },
  'scroll': { label: 'Scroll', icon: MouseScrollIcon }
}

function Key({ input }: { input: Input }) {
  const mouse = MOUSE[input]
  if (mouse) {
    return (
      <span className="flex items-center text-slate-800">
        <mouse.icon aria-hidden size={22} />
        {mouse.drag && <ArrowsOutCardinalIcon aria-hidden weight="bold" size={14} />}
        <span className="sr-only">{mouse.label}</span>
      </span>
    )
  }
  return <kbd className="grid h-6 min-w-6 place-items-center rounded-md border-2 border-b-4 border-stone-200 bg-white px-1.5 font-sans text-xs leading-none font-bold text-slate-800">{input}</kbd>
}

export default function Hints({ state, now }: { state: EditorState, now: PointerState }) {
  return (
    <div className="pointer-events-none absolute bottom-3 left-3 right-90 grid justify-items-start gap-2">
      {state.notice && (
        <p role="alert" className="pointer-events-auto flex items-center gap-2 rounded-2xl bg-rose-100 py-2 pl-4 pr-2 text-sm font-semibold text-rose-950 shadow-lg">
          {state.notice}
          <button type="button" aria-label="Dismiss" className="grid size-8 shrink-0 place-items-center rounded-full hover:bg-rose-200" onClick={() => set({ notice: null })}><XIcon weight="bold" size={16} /></button>
        </p>
      )}
      <ul aria-label="Controls" className={`${FLOATING} flex min-h-11 flex-wrap items-center gap-x-5 gap-y-1.5 px-4 py-2 text-sm font-semibold text-slate-700`}>
        {promptsFor(state, now).map(([inputs, action]) => (
          <li key={inputs.join('+')} className="flex min-w-0 items-center gap-1.5">
            {inputs.map(input => <Key key={input} input={input} />)}
            <span className="max-w-64 truncate">{action}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
