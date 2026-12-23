import { useEffect, useRef } from 'react'
import { ArrowDownIcon, ArrowUpIcon, TrashIcon } from '@phosphor-icons/react'
import {
  BADGES, buildCorridors, clearTrackOrder, dukuhAtas, familyOf, ICON_LABELS, ICON_NAMES, isLoop, joins, mainId, numberStations, PALETTE, restackArea, restackLine, segmentKey, setBranch, setNumber, setOneWay, setSection, setSkips, setTrackOrder, SIDE_VECTOR, stretchAround, textOn,
  unpinLabels, updateArea, updateIcon, updateLine, updateStation, updateText,
  type Area, type AreaKind, type Badges, type LabelSide, type Line, type LineType, type MapDoc, type MapIcon, type MapText, type SectionStyle, type Sheet, type TextStyle
} from '@commute/bunmo-renderer/editor'
import { MapGlyph } from './icons'
import { deleteSelection, edit, replaceMap, set, startBranch, useEditor } from './store'

const FIELD_BASE = 'rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus-visible:border-blue-600 focus-visible:outline-1 focus-visible:outline-blue-600'
const FIELD = `w-full ${FIELD_BASE}`
const BUTTON = 'rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-medium hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-40'
const SMALL = 'grid size-7 place-items-center rounded-md text-slate-600 hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-30'

function Field({ label, children }: { label: string, children: React.ReactNode }) {
  return (
    <label className="grid gap-1 text-sm">
      <span className="text-slate-600">{label}</span>
      {children}
    </label>
  )
}

function Section({ title, children }: { title: string, children: React.ReactNode }) {
  return (
    <section className="grid gap-3 border-t border-slate-200 py-4 first:border-0 first:pt-0">
      <h2 className="text-sm font-semibold">{title}</h2>
      {children}
    </section>
  )
}

function Chip({ line }: { line: Line }) {
  return line.type === 'rail'
    ? <span className="grid size-7 shrink-0 place-items-center rounded-full border-4 bg-white text-xs font-bold" style={{ borderColor: line.color }}>{line.code}</span>
    : <span className="grid h-6 min-w-7 shrink-0 place-items-center rounded-full px-1.5 text-xs font-bold" style={{ background: line.color, color: textOn(line.color) }}>{line.code}</span>
}

function Choice<T extends string>({ label, options, value, onChange }: { label: string, options: [T, string][], value: T | null, onChange: (value: T) => void }) {
  return (
    <div className="grid auto-cols-fr grid-flow-col gap-1 rounded-lg bg-slate-100 p-1" role="group" aria-label={label}>
      {options.map(([type, name]) => (
        <button
          key={type}
          type="button"
          aria-pressed={value === type}
          onClick={() => onChange(type)}
          className="rounded-md py-1 text-sm font-medium text-slate-600 focus-visible:outline-2 focus-visible:outline-blue-600 aria-pressed:bg-white aria-pressed:text-slate-900 aria-pressed:shadow-sm"
        >
          {name}
        </button>
      ))}
    </div>
  )
}

const TYPES: [LineType, string][] = [['rail', 'Rail'], ['brt', 'BRT']]

function TrackStyle({ doc, line, segment }: { doc: MapDoc, line: Line, segment?: [string, string] }) {
  const options: ['normal' | SectionStyle, string][] = line.type === 'brt'
    ? [['normal', 'Normal'], ['express', 'Express'], ['planned', 'Planned']]
    : [['normal', 'Normal'], ['planned', 'Planned']]
  const stretch = segment ? stretchAround(doc, line, segment) : []
  const row = (label: string, nodes: string[]) => {
    const styles = new Set(nodes.slice(1).map((id, i) => line.sections[segmentKey(nodes[i], id)] ?? 'normal'))
    return (
      <div className="grid gap-1 text-sm">
        <span className="text-slate-600">{label}</span>
        <Choice
          label={label}
          options={options}
          value={styles.size === 1 ? [...styles][0] : null}
          onChange={v => edit(d => setSection(d, line.id, nodes, v === 'normal' ? null : v))}
        />
      </div>
    )
  }
  return (
    <Section title="Track style">
      {stretch.length > 1
        ? row(`${placeName(doc, stretch[0], 'start')} to ${placeName(doc, stretch[stretch.length - 1], 'end')}`, stretch)
        : <p className="text-sm text-slate-600">Click a stretch of the line to change only that part.</p>}
      {row('Whole line', line.path)}
    </Section>
  )
}

const placeName = (doc: MapDoc, id: string, fallback: string) => doc.nodes[id].station?.name.replace(/\s+/g, ' ').trim() || fallback

const SIDES = Object.keys(SIDE_VECTOR) as (keyof typeof SIDE_VECTOR)[]
const SLANTS: [LabelSide, string][] = [['slant-n', 'Slanted above'], ['slant-s', 'Slanted below']]
// Solid when chosen by hand, outlined when bunmo chose it.
const CHOSEN = 'aria-pressed:bg-slate-900 aria-pressed:text-white'
const SUGGESTED = 'aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-slate-400'

const BADGE_LABELS: Record<Badges, string> = { both: 'Both ends', start: 'First end', end: 'Last end', none: 'None' }

function LinePanel({ doc, line, segment }: { doc: MapDoc, line: Line, segment?: [string, string] }) {
  const change = (c: Parameters<typeof updateLine>[2], tag = '') => edit(d => updateLine(d, line.id, c), tag && `${tag}:${line.id}`)
  const index = doc.lines.indexOf(line)
  const canRestack = (by: 1 | -1) => (by > 0 ? doc.lines.slice(index + 1) : doc.lines.slice(0, index)).some(l => !l.branchOf)
  return (
    <>
      <Section title={line.branchOf ? 'Branch' : 'Line'}>
        <div className="grid grid-cols-[5rem_1fr] gap-2">
          <Field label="Code">
            <input className={FIELD} value={line.code} maxLength={5} onChange={e => change({ code: e.target.value }, 'code')} />
          </Field>
          <Field label="Name">
            <input className={FIELD} value={line.name} onChange={e => change({ name: e.target.value }, 'name')} />
          </Field>
        </div>
        <Choice label="Line type" options={TYPES} value={line.type} onChange={type => change({ type })} />
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Colour">
          {PALETTE.map(c => (
            <button
              key={c}
              type="button"
              aria-label={c}
              aria-pressed={line.color.toUpperCase() === c}
              onClick={() => change({ color: c })}
              className="size-7 rounded-full ring-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 aria-pressed:ring-2 aria-pressed:ring-slate-900"
              style={{ background: c }}
            />
          ))}
          <input
            type="color"
            aria-label="Custom colour"
            value={line.color}
            onChange={e => change({ color: e.target.value }, 'color')}
            className="h-7 w-10 cursor-pointer rounded border border-slate-300 bg-white"
          />
        </div>
        <Field label="Badge at">
          <select className={FIELD} value={line.badges} onChange={e => change({ badges: e.target.value as Badges })}>
            {BADGES.map(b => <option key={b} value={b}>{BADGE_LABELS[b]}</option>)}
          </select>
        </Field>
        <label className="flex items-center gap-1.5 text-sm">
          <input type="checkbox" checked={line.beside} onChange={e => change({ beside: e.target.checked })} />
          Repeat the code beside the track
        </label>
        {line.beside && (
          <Field label="Text beside the track">
            <input className={FIELD} value={line.besideText} placeholder={line.code} maxLength={40} onChange={e => change({ besideText: e.target.value }, 'beside')} />
          </Field>
        )}
        {!line.branchOf && (
          <div className="flex gap-2">
            <button type="button" className={BUTTON} disabled={!canRestack(1)} onClick={() => edit(d => restackLine(d, line.id, 1))}>Bring forward</button>
            <button type="button" className={BUTTON} disabled={!canRestack(-1)} onClick={() => edit(d => restackLine(d, line.id, -1))}>Send back</button>
          </div>
        )}
      </Section>
      <BranchSection doc={doc} line={line} />
      <TrackStyle doc={doc} line={line} segment={segment} />
      <Section title="Number the stations">
        <div className="flex gap-2">
          <button type="button" className={BUTTON} onClick={() => edit(d => numberStations(d, line.id))}>From first end</button>
          <button type="button" className={BUTTON} onClick={() => edit(d => numberStations(d, line.id, true))}>From last end</button>
        </div>
      </Section>
      {segment && <TrackPanel doc={doc} segment={segment} />}
      <DeleteButton label="Delete line" />
    </>
  )
}

function BranchSection({ doc, line }: { doc: MapDoc, line: Line }) {
  const main = mainId(line)
  const branches = doc.lines.filter(l => l.branchOf === line.id)
  // Only lines it would really stay a branch of.
  const hosts = doc.lines.filter(l => !l.branchOf && l.id !== line.id
    && (l.id === main || setBranch(doc, line.id, l.id).lines.some(m => m.id === line.id && m.branchOf === l.id)))
  return (
    <Section title="Branches">
      {hosts.length > 0 && (
        <Field label="Branch of">
          <select className={FIELD} value={line.branchOf ?? ''} onChange={e => edit(d => setBranch(d, line.id, e.target.value || null))}>
            <option value="">None, it's its own line</option>
            {hosts.map(l => <option key={l.id} value={l.id}>{[l.code, l.name].filter(Boolean).join(' · ')}</option>)}
          </select>
        </Field>
      )}
      {line.branchOf && <p className="text-sm text-slate-600">Shares its code, colour and type with the whole line. Changing them here changes them everywhere.</p>}
      {branches.length > 0 && (
        <ul className="grid gap-0.5">
          {branches.map(l => <li key={l.id}><LineButton line={l} /></li>)}
        </ul>
      )}
      <button type="button" className={`${BUTTON} justify-self-start`} onClick={() => startBranch(main)}>Draw a branch</button>
    </Section>
  )
}

function LineButton({ line }: { line: Line }) {
  return (
    <button
      type="button"
      onClick={() => set({ selection: { kind: 'line', id: line.id } })}
      className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left text-sm hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600"
    >
      <Chip line={line} />
      <span className="truncate">{line.name}</span>
    </button>
  )
}

function TrackPanel({ doc, segment }: { doc: MapDoc, segment: [string, string] }) {
  const found = buildCorridors(doc).bySegment.get(segmentKey(...segment))
  if (!found || found.corridor.order.length < 2) return null
  const { corridor: { nodes, order, anchor } } = found
  const [a, b] = [doc.nodes[nodes[0]], doc.nodes[nodes[1]]]
  // List it the way it looks on screen: top to bottom, or left to right.
  const upright = a.x === b.x
  const flip = upright ? b.y > a.y : b.x < a.x
  const shown = flip ? order.toReversed() : order
  const write = (next: string[], nextAnchor: string) =>
    edit(d => setTrackOrder(d, nodes, { order: flip ? next.toReversed() : next, anchor: nextAnchor }))
  const byHand = nodes.some((n, i) => i > 0 && doc.trackOrders[segmentKey(nodes[i - 1], n)])
  const swap = (i: number, j: number) => {
    const next = [...shown]
    ;[next[i], next[j]] = [next[j], next[i]]
    write(next, anchor)
  }
  return (
    <Section title="Shared track here">
      <p className="text-sm text-slate-600">{`Listed ${upright ? 'left to right' : 'top to bottom'}. The line on the grid stays put and the others sit beside it.`}</p>
      <ul className="grid gap-1">
        {shown.map((id, i) => {
          const line = doc.lines.find(l => l.id === id)!
          return (
            <li key={id} className="flex items-center gap-2 rounded-lg bg-slate-50 px-2 py-1">
              <Chip line={line} />
              <label className="flex flex-1 items-center gap-1.5 text-sm">
                <input type="radio" name="anchor" checked={anchor === id} onChange={() => write(shown, id)} />
                On the grid
              </label>
              <button type="button" className={SMALL} aria-label={`Move ${line.name} up the list`} disabled={i === 0} onClick={() => swap(i, i - 1)}><ArrowUpIcon size={16} /></button>
              <button type="button" className={SMALL} aria-label={`Move ${line.name} down the list`} disabled={i === shown.length - 1} onClick={() => swap(i, i + 1)}><ArrowDownIcon size={16} /></button>
            </li>
          )
        })}
      </ul>
      {byHand && <button type="button" className={`${BUTTON} justify-self-start`} onClick={() => edit(d => clearTrackOrder(d, nodes))}>Order automatically</button>}
    </Section>
  )
}

/** Where a line is heading from a station: its terminus, or the next stop round a loop. */
function towards(doc: MapDoc, line: Line, id: string, way: 1 | -1): string {
  const loop = isLoop(line.path)
  const path = loop ? line.path.slice(1) : line.path
  const at = path.indexOf(id)
  const ahead = path.map((_, i) => path[(at + way * (i + 1) + path.length * 2) % path.length])
  const goal = loop ? ahead.find(n => n !== id && doc.nodes[n].station) : path[way > 0 ? path.length - 1 : 0]
  return goal && goal !== id ? placeName(doc, goal, way > 0 ? 'the last end' : 'the first end') : way > 0 ? 'the last end' : 'the first end'
}

function StationPanel({ doc, id }: { doc: MapDoc, id: string }) {
  const station = doc.nodes[id].station!
  // A branch shares the stop of the line it leaves.
  const lines = doc.lines.filter(l => l.path.includes(id) && !joins(doc, l, id))
  return (
    <>
      <Section title="Station">
        <Field label="Name">
          <textarea
            className={FIELD}
            rows={2}
            value={station.name}
            onChange={e => edit(d => updateStation(d, id, { name: e.target.value }), `station:${id}`)}
          />
        </Field>
        <Field label="ID in your app">
          <input
            className={FIELD}
            value={station.ref ?? ''}
            placeholder="Optional"
            onChange={e => edit(d => updateStation(d, id, { ref: e.target.value.trim() }), `ref:${id}`)}
          />
        </Field>
        <div className="grid gap-1 text-sm">
          <span className="text-slate-600">Label position</span>
          <div className="grid w-28 grid-cols-3 gap-1" role="group" aria-label="Label position">
            {[-1, 0, 1].flatMap(y => [-1, 0, 1].map((x) => {
              const side = SIDES.find(s => SIDE_VECTOR[s].x === x && SIDE_VECTOR[s].y === y)
              if (!side) {
                return (
                  <button
                    key="auto"
                    type="button"
                    aria-pressed={!station.pinned}
                    title="Let the label find a clear side"
                    onClick={() => edit(d => unpinLabels(d, [id]))}
                    className="h-8 rounded-md text-xs font-medium text-slate-600 hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-blue-600 aria-pressed:bg-slate-900 aria-pressed:text-white"
                  >
                    Auto
                  </button>
                )
              }
              return (
                <button
                  key={side}
                  type="button"
                  aria-label={side.toUpperCase()}
                  aria-pressed={station.label === side}
                  onClick={() => edit(d => updateStation(d, id, { label: side }))}
                  className={`h-8 rounded-md bg-slate-100 hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-blue-600 ${station.pinned ? CHOSEN : SUGGESTED}`}
                />
              )
            }))}
          </div>
          <div className="flex gap-1">
            {SLANTS.map(([side, name]) => (
              <button
                key={side}
                type="button"
                aria-pressed={station.label === side}
                onClick={() => edit(d => updateStation(d, id, { label: side }))}
                className={`rounded-md bg-slate-100 px-2 py-1.5 text-xs font-medium hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-blue-600 ${station.pinned ? CHOSEN : SUGGESTED}`}
              >
                {name}
              </button>
            ))}
          </div>
        </div>
      </Section>
      <Section title="Lines">
        {!lines.length && <p className="text-sm text-slate-600">Not on a line yet. Draw one through it to connect it.</p>}
        <ul className="grid gap-1.5">
          {lines.map(l => (
            <li key={l.id} className="flex flex-wrap items-center gap-2 text-sm">
              <Chip line={l} />
              <label className="flex flex-1 items-center gap-1.5">
                <input type="checkbox" checked={!l.skips.includes(id)} onChange={e => edit(d => setSkips(d, l.id, id, !e.target.checked))} />
                Stops here
              </label>
              <input
                className={`${FIELD_BASE} w-20`}
                aria-label={`Station number on ${l.name}`}
                placeholder="No."
                maxLength={4}
                disabled={l.skips.includes(id)}
                value={l.numbers[id] ?? ''}
                onChange={e => edit(d => setNumber(d, l.id, id, e.target.value), `number:${l.id}:${id}`)}
              />
              {l.type === 'brt' && !l.skips.includes(id) && (
                <select
                  className={FIELD}
                  aria-label={`Direction ${l.name} stops in`}
                  value={l.oneWay[id] ?? 'both'}
                  onChange={e => edit(d => setOneWay(d, l.id, id, e.target.value === 'both' ? null : e.target.value as 'forward' | 'back'))}
                >
                  <option value="both">Stops both ways</option>
                  <option value="forward">{`Only towards ${towards(doc, l, id, 1)}`}</option>
                  <option value="back">{`Only towards ${towards(doc, l, id, -1)}`}</option>
                </select>
              )}
            </li>
          ))}
        </ul>
      </Section>
      <DeleteButton label="Delete station" />
    </>
  )
}

const FILLS: [AreaKind, string][] = [['water', 'Water'], ['park', 'Park'], ['land', 'Land']]
const RIVER_WIDTHS: [string, string][] = [['20', 'Thin'], ['40', 'Medium'], ['80', 'Wide']]
const TEXT_NAMES: Record<TextStyle, string> = { district: 'District name', water: 'Water name', place: 'Place name', note: 'Note' }
const TURNS: [string, string][] = [['0', 'Level'], ['45', 'Slanted'], ['90', 'Upright']]

function AreaPanel({ doc, area }: { doc: MapDoc, area: Area }) {
  const index = doc.areas.indexOf(area)
  const title = area.kind === 'river' ? 'River' : area.kind === 'connection' ? 'Connection area' : 'Area'
  return (
    <>
      <Section title={title}>
        {area.kind === 'river' && (
          <Choice label="Width" options={RIVER_WIDTHS} value={String(area.width)} onChange={w => edit(d => updateArea(d, area.id, { width: Number(w) }))} />
        )}
        {area.kind === 'connection'
          ? <p className="text-sm text-slate-600">For stations close enough to walk between, where you leave one to reach the other.</p>
          : (
              <>
                {area.kind !== 'river' && <Choice label="Kind of area" options={FILLS} value={area.kind} onChange={kind => edit(d => updateArea(d, area.id, { kind }))} />}
                <div className="flex gap-2">
                  <button type="button" className={BUTTON} disabled={!doc.areas[index + 1]} onClick={() => edit(d => restackArea(d, area.id, 1))}>Bring forward</button>
                  <button type="button" className={BUTTON} disabled={!doc.areas[index - 1]} onClick={() => edit(d => restackArea(d, area.id, -1))}>Send back</button>
                </div>
                <p className="text-sm text-slate-600">Drag the small dot on a side to add a corner there.</p>
              </>
            )}
      </Section>
      <DeleteButton label={`Delete ${title.toLowerCase()}`} whole />
    </>
  )
}

function TextPanel({ text }: { text: MapText }) {
  const field = useRef<HTMLTextAreaElement>(null)
  const { freshText } = useEditor()
  useEffect(() => {
    if (freshText !== text.id) return
    field.current!.select()
    set({ freshText: null })
  }, [freshText, text.id])
  return (
    <>
      <Section title="Text">
        <Field label="Text">
          <textarea ref={field} className={FIELD} rows={2} value={text.text} onChange={e => edit(d => updateText(d, text.id, { text: e.target.value }), `text:${text.id}`)} />
        </Field>
        <Field label="Style">
          <select className={FIELD} value={text.style} onChange={e => edit(d => updateText(d, text.id, { style: e.target.value as TextStyle }))}>
            {Object.entries(TEXT_NAMES).map(([style, name]) => <option key={style} value={style}>{name}</option>)}
          </select>
        </Field>
        <Choice label="Direction" options={TURNS} value={String(text.turn)} onChange={t => edit(d => updateText(d, text.id, { turn: Number(t) as MapText['turn'] }))} />
      </Section>
      <DeleteButton label="Delete text" />
    </>
  )
}

function IconPanel({ icon }: { icon: MapIcon }) {
  return (
    <>
      <Section title="Icon">
        <div className="grid grid-cols-6 gap-1" role="group" aria-label="Icon">
          {ICON_NAMES.map(name => (
            <button
              key={name}
              type="button"
              title={ICON_LABELS[name]}
              aria-label={ICON_LABELS[name]}
              aria-pressed={icon.icon === name}
              onClick={() => edit(d => updateIcon(d, icon.id, { icon: name }))}
              className="grid aspect-square place-items-center rounded-lg hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-blue-600 aria-pressed:ring-2 aria-pressed:ring-blue-600"
            >
              <MapGlyph icon={name} />
            </button>
          ))}
        </div>
      </Section>
      <DeleteButton label="Delete icon" />
    </>
  )
}

/** `whole` deletes an area even while one of its corners is chosen. */
function DeleteButton({ label, whole }: { label: string, whole?: boolean }) {
  const { selection } = useEditor()
  const press = () => {
    if (whole && selection?.kind === 'area') set({ selection: { kind: 'area', id: selection.id } })
    deleteSelection()
  }
  return (
    <div className="border-t border-slate-200 pt-4">
      <button type="button" className={`${BUTTON} flex items-center gap-1.5 text-red-700`} onClick={press}>
        <TrashIcon size={16} />
        {label}
      </button>
    </div>
  )
}

function SheetSection({ doc: { name, sheet } }: { doc: MapDoc }) {
  const change = (c: Partial<Sheet>, tag = '') => edit(d => ({ ...d, sheet: { ...d.sheet, ...c } }), tag)
  return (
    <Section title="Title and legend">
      <label className="flex items-center gap-1.5 text-sm">
        <input type="checkbox" checked={sheet.shown} onChange={e => change({ shown: e.target.checked })} />
        Show them around the map
      </label>
      {sheet.shown && (
        <>
          <Field label="Title">
            <input className={FIELD} value={sheet.title} placeholder={name} onChange={e => change({ title: e.target.value }, 'title')} />
          </Field>
          <Field label="Subtitle">
            <input className={FIELD} value={sheet.subtitle} onChange={e => change({ subtitle: e.target.value }, 'subtitle')} />
          </Field>
          <p className="text-sm text-slate-600">The legend lists your lines and the symbols on the map. Exports include it.</p>
        </>
      )}
    </Section>
  )
}

function MapPanel({ doc }: { doc: MapDoc }) {
  return (
    <>
      <Section title="Map">
        <Field label="Name">
          <input className={FIELD} value={doc.name} onChange={e => edit(d => ({ ...d, name: e.target.value }), 'map')} />
        </Field>
        {Object.values(doc.nodes).some(n => n.station?.pinned) && (
          <button type="button" className={`${BUTTON} justify-self-start`} onClick={() => edit(d => unpinLabels(d))}>Place all labels automatically</button>
        )}
      </Section>
      <SheetSection doc={doc} />
      <Section title="Lines">
        {doc.lines.length
          ? (
              <ul className="grid gap-0.5">
                {doc.lines.filter(l => !l.branchOf).toReversed().flatMap(main => familyOf(doc, main).sort((a, b) => Number(!!a.branchOf) - Number(!!b.branchOf))).map(l => (
                  <li key={l.id} className={l.branchOf && 'pl-5'}><LineButton line={l} /></li>
                ))}
              </ul>
            )
          : (
              <>
                <p className="text-sm text-slate-600">No lines yet. Pick Draw line and click where the stations go, or add the stations first and connect them.</p>
                {!Object.keys(doc.nodes).length && <button type="button" className={`${BUTTON} justify-self-start`} onClick={() => replaceMap(dukuhAtas())}>Open the example</button>}
              </>
            )}
      </Section>
    </>
  )
}

export default function Panel() {
  const { history: { present: doc }, selection, tool, newType, draft } = useEditor()
  const line = selection?.kind === 'line' ? doc.lines.find(l => l.id === selection.id) : undefined
  const node = selection?.kind === 'node' ? doc.nodes[selection.id] : undefined
  const area = selection?.kind === 'area' ? doc.areas.find(a => a.id === selection.id) : undefined
  const text = selection?.kind === 'text' ? doc.texts.find(t => t.id === selection.id) : undefined
  const icon = selection?.kind === 'icon' ? doc.icons.find(i => i.id === selection.id) : undefined
  return (
    <aside className="w-80 shrink-0 overflow-y-auto border-l border-slate-200 bg-white p-4">
      {tool === 'line' && !line && !draft && (
        <Section title="New line">
          <Choice label="Line type" options={TYPES} value={newType} onChange={type => set({ newType: type })} />
        </Section>
      )}
      {line && <LinePanel doc={doc} line={line} segment={selection?.kind === 'line' ? selection.segment : undefined} />}
      {node?.station && <StationPanel doc={doc} id={node.id} />}
      {node && !node.station && (
        <Section title="Bend">
          <p className="text-sm text-slate-600">Drag it to reshape the line.</p>
          <DeleteButton label="Delete bend" />
        </Section>
      )}
      {selection?.kind === 'link' && (
        <Section title="Interchange">
          <DeleteButton label="Delete link" />
        </Section>
      )}
      {area && <AreaPanel doc={doc} area={area} />}
      {text && <TextPanel key={text.id} text={text} />}
      {icon && <IconPanel icon={icon} />}
      {!selection && <MapPanel doc={doc} />}
    </aside>
  )
}
