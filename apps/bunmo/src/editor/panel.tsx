import { ArrowDownIcon, ArrowUpIcon, TrashIcon } from '@phosphor-icons/react'
import { dukuhAtas } from '../examples/dukuh-atas'
import { buildCorridors } from '../layout/corridors'
import { SIDE_VECTOR } from '../layout/labels'
import { numberStations, restackLine, setNumber, setSkips, setTrackOrder, updateLine, updateStation } from '../model/edit'
import { BADGES, LABEL_SIDES, segmentKey, type Badges, type Line, type LineType, type MapDoc } from '../model/types'
import { textOn } from '../scene/build-scene'
import { PALETTE } from '../scene/style'
import { deleteSelection, edit, replaceMap, set, useEditor } from './store'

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

function TypePicker({ value, onChange }: { value: LineType, onChange: (type: LineType) => void }) {
  return (
    <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1" role="group" aria-label="Line type">
      {([['rail', 'Rail'], ['brt', 'BRT']] as const).map(([type, label]) => (
        <button
          key={type}
          type="button"
          aria-pressed={value === type}
          onClick={() => onChange(type)}
          className="rounded-md py-1 text-sm font-medium text-slate-600 focus-visible:outline-2 focus-visible:outline-blue-600 aria-pressed:bg-white aria-pressed:text-slate-900 aria-pressed:shadow-sm"
        >
          {label}
        </button>
      ))}
    </div>
  )
}

const BADGE_LABELS: Record<Badges, string> = { both: 'Both ends', start: 'First end', end: 'Last end', none: 'None' }

function LinePanel({ doc, line, segment }: { doc: MapDoc, line: Line, segment?: [string, string] }) {
  const change = (c: Parameters<typeof updateLine>[2], tag = '') => edit(d => updateLine(d, line.id, c), tag && `${tag}:${line.id}`)
  const index = doc.lines.indexOf(line)
  return (
    <>
      <Section title="Line">
        <div className="grid grid-cols-[5rem_1fr] gap-2">
          <Field label="Code">
            <input className={FIELD} value={line.code} maxLength={5} onChange={e => change({ code: e.target.value }, 'code')} />
          </Field>
          <Field label="Name">
            <input className={FIELD} value={line.name} onChange={e => change({ name: e.target.value }, 'name')} />
          </Field>
        </div>
        <TypePicker value={line.type} onChange={type => change({ type })} />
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
        <div className="flex gap-2">
          <button type="button" className={BUTTON} disabled={!doc.lines[index + 1]} onClick={() => edit(d => restackLine(d, line.id, 1))}>Bring forward</button>
          <button type="button" className={BUTTON} disabled={!doc.lines[index - 1]} onClick={() => edit(d => restackLine(d, line.id, -1))}>Send back</button>
        </div>
      </Section>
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
    </Section>
  )
}

function StationPanel({ doc, id }: { doc: MapDoc, id: string }) {
  const station = doc.nodes[id].station!
  const lines = doc.lines.filter(l => l.path.includes(id))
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
        <div className="grid gap-1 text-sm">
          <span className="text-slate-600">Label position</span>
          <div className="grid w-28 grid-cols-3 gap-1" role="group" aria-label="Label position">
            {[-1, 0, 1].flatMap(y => [-1, 0, 1].map((x) => {
              const side = LABEL_SIDES.find(s => SIDE_VECTOR[s].x === x && SIDE_VECTOR[s].y === y)
              if (!side) return <span key="centre" className="m-auto size-3 rounded-full border-2 border-slate-900" />
              return (
                <button
                  key={side}
                  type="button"
                  aria-label={side.toUpperCase()}
                  aria-pressed={station.label === side}
                  onClick={() => edit(d => updateStation(d, id, { label: side }))}
                  className="h-8 rounded-md bg-slate-100 hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-blue-600 aria-pressed:bg-slate-900"
                />
              )
            }))}
          </div>
        </div>
      </Section>
      <Section title="Lines">
        {!lines.length && <p className="text-sm text-slate-600">Not on a line yet. Draw one through it to connect it.</p>}
        <ul className="grid gap-1.5">
          {lines.map(l => (
            <li key={l.id} className="flex items-center gap-2 text-sm">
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
            </li>
          ))}
        </ul>
      </Section>
      <DeleteButton label="Delete station" />
    </>
  )
}

function DeleteButton({ label }: { label: string }) {
  return (
    <div className="border-t border-slate-200 pt-4">
      <button type="button" className={`${BUTTON} flex items-center gap-1.5 text-red-700`} onClick={deleteSelection}>
        <TrashIcon size={16} />
        {label}
      </button>
    </div>
  )
}

function MapPanel({ doc }: { doc: MapDoc }) {
  return (
    <>
      <Section title="Map">
        <Field label="Name">
          <input className={FIELD} value={doc.name} onChange={e => edit(d => ({ ...d, name: e.target.value }), 'map')} />
        </Field>
      </Section>
      <Section title="Lines">
        {doc.lines.length
          ? (
              <ul className="grid gap-0.5">
                {doc.lines.toReversed().map(l => (
                  <li key={l.id}>
                    <button
                      type="button"
                      onClick={() => set({ selection: { kind: 'line', id: l.id } })}
                      className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left text-sm hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600"
                    >
                      <Chip line={l} />
                      <span className="truncate">{l.name}</span>
                    </button>
                  </li>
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
  return (
    <aside className="w-80 shrink-0 overflow-y-auto border-l border-slate-200 bg-white p-4">
      {tool === 'line' && !line && !draft && (
        <Section title="New line">
          <TypePicker value={newType} onChange={type => set({ newType: type })} />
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
      {!selection && <MapPanel doc={doc} />}
    </aside>
  )
}
