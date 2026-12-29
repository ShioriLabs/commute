import { useEffect, useMemo, useRef } from 'react'
import { ArrowDownIcon, ArrowUpIcon, CaretRightIcon, GitBranchIcon, TrashIcon, WarningIcon, XIcon } from '@phosphor-icons/react'
import {
  BADGES, branchHosts, buildCorridors, clearTrackOrder, familyOf, ICON_LABELS, ICON_NAMES, isClosed, isLoop, isRail, isStrip, joins, mainId, numberStations, ownStations, PALETTE, restackArea, restackLine, segmentKey, setBadgesAt, setBesideAt, setBranch, setNumber, setOneWay, setSection, setSkips, setTrackOrder, SIDE_VECTOR, stretchAround,
  unpinLabels, updateArea, updateIcon, updateLine, updateStation, updateText,
  type Area, type AreaKind, type Badges, type Crossing, type LabelAlign, type LabelSide, type Line, type LineType, type MapDoc, type MapIcon, type MapText, type SectionStyle, type Sheet, type TextStyle
} from '@commute/bunmo-renderer/editor'
import type { CanvasHandle } from './canvas'
import { EXAMPLES, openExample } from './examples'
import { MapGlyph } from './icons'
import { crossingsOf, deleteSelection, deleteWithStations, edit, lineLabel, set, startBranch, useEditor } from './store'
import { BUTTON, Check, Choice, Field, Fields, FLOATING, Hint, INPUT, Roundel, Section, SMALL, TEXTAREA } from './ui'

const RAIL_TYPES: [LineType, string][] = [['rail', 'Rail'], ['local', 'Local'], ['highspeed', 'HSR']]
const BUS_TYPES: [LineType, string][] = [['brt', 'BRT'], ['bus', 'Bus']]

function TypePicker({ value, onChange }: { value: LineType, onChange: (type: LineType) => void }) {
  const rail = isRail(value)
  return (
    <div className="grid gap-1.5">
      <Choice label="Line type" options={[['rail', 'Rail'], ['brt', 'Bus']]} value={rail ? 'rail' : 'brt'} onChange={type => isRail(type) !== rail && onChange(type)} />
      <Choice label={rail ? 'Kind of rail' : 'Kind of bus'} options={rail ? RAIL_TYPES : BUS_TYPES} value={value} onChange={onChange} />
    </div>
  )
}

function TrackStyle({ doc, line, segment }: { doc: MapDoc, line: Line, segment?: [string, string] }) {
  const options: ['normal' | SectionStyle, string][] = !isRail(line.type)
    ? [['normal', 'Normal'], ['express', 'Express'], ['planned', 'Planned']]
    : [['normal', 'Normal'], ['planned', 'Planned']]
  const stretch = segment ? stretchAround(doc, line, segment) : []
  const row = (label: string, nodes: string[]) => {
    const styles = new Set(nodes.slice(1).map((id, i) => line.sections[segmentKey(nodes[i], id)] ?? 'normal'))
    return (
      <div className="grid gap-1.5">
        <span className="px-1 text-xs font-semibold text-slate-600">{label}</span>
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
        : <Hint>Click a stretch of the line to change only that part</Hint>}
      {row('Whole line', line.path)}
    </Section>
  )
}

const placeName = (doc: MapDoc, id: string, fallback: string) => doc.nodes[id].station?.name.replace(/\s+/g, ' ').trim() || fallback

const SIDES = Object.keys(SIDE_VECTOR) as (keyof typeof SIDE_VECTOR)[]
const ALIGNS: ['auto' | LabelAlign, string][] = [['auto', 'Auto'], ['left', 'Left'], ['center', 'Center'], ['right', 'Right']]
const SLANTS: [LabelSide, string][] = [['slant-n', 'Slanted above'], ['slant-s', 'Slanted below']]
// Solid when chosen by hand, outlined when bunmo chose it.
const CHOSEN = 'aria-pressed:bg-brand aria-pressed:text-slate-900'
const SUGGESTED = 'aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-brand'

function Header({ title, kind, lines = [] }: { title: string, kind?: string, lines?: Line[] }) {
  return (
    <header className="flex items-start gap-3">
      {lines.length === 1 && <Roundel line={lines[0]} large />}
      <div className="grid min-w-0 flex-1 gap-1">
        <h2 className="text-lg leading-tight font-bold wrap-break-word">{title}</h2>
        {lines.length > 1 && <div className="flex flex-wrap gap-1">{lines.map(l => <Roundel key={l.id} line={l} />)}</div>}
        {kind && <p className="text-sm text-slate-600">{kind}</p>}
      </div>
      <button type="button" aria-label="Close" className="-mt-1 -mr-1.5 grid size-9 shrink-0 place-items-center rounded-full text-slate-700 hover:bg-stone-100" onClick={() => set({ selection: null })}>
        <XIcon weight="bold" size={20} />
      </button>
    </header>
  )
}

const BADGE_LABELS: Record<Badges, string> = { both: 'Both ends', start: 'First end', end: 'Last end', none: 'None' }

function LinePanel({ doc, line, segment, warnings }: { doc: MapDoc, line: Line, segment?: [string, string], warnings: React.ReactNode }) {
  const change = (c: Parameters<typeof updateLine>[2], tag = '') => edit(d => updateLine(d, line.id, c), tag && `${tag}:${line.id}`)
  const index = doc.lines.indexOf(line)
  const loop = isClosed(line)
  const canRestack = (by: 1 | -1) => (by > 0 ? doc.lines.slice(index + 1) : doc.lines.slice(0, index)).some(l => !l.branchOf)
  return (
    <>
      <Header title={line.name || line.code} kind={line.branchOf ? `Branch of ${lineLabel(doc.lines.find(l => l.id === line.branchOf)!)}` : 'Line'} lines={[line]} />
      {warnings}
      <Section title="Details">
        <Fields>
          <Field label="Code">
            <input className={INPUT} value={line.code} maxLength={5} onChange={e => change({ code: e.target.value }, 'code')} />
          </Field>
          <Field label="Name">
            <input className={INPUT} value={line.name} onChange={e => change({ name: e.target.value }, 'name')} />
          </Field>
          <Field label="Badge at">
            <select className={`${INPUT} -mx-1`} value={loop && line.badges !== 'none' ? 'both' : line.badges} onChange={e => change({ badges: e.target.value as Badges })}>
              {(loop ? ['both', 'none'] as const : BADGES).map(b => <option key={b} value={b}>{loop && b === 'both' ? 'First station' : BADGE_LABELS[b]}</option>)}
            </select>
          </Field>
        </Fields>
        <TypePicker value={line.type} onChange={type => change({ type })} />
        <div className="grid grid-cols-9 justify-items-center gap-y-2" role="group" aria-label="Colour">
          {PALETTE.map(c => (
            <button
              key={c}
              type="button"
              aria-label={c}
              aria-pressed={line.color.toUpperCase() === c}
              onClick={() => change({ color: c })}
              className="size-7 rounded-full ring-offset-2 transition-transform duration-150 ease-ios-spring active:scale-90 aria-pressed:ring-2 aria-pressed:ring-slate-800"
              style={{ background: c }}
            />
          ))}
          <input
            type="color"
            aria-label="Pick Custom Colour"
            value={line.color}
            onChange={e => change({ color: e.target.value }, 'color')}
            title="Pick Custom Colour"
            className="size-7 appearance-none rounded-full border-2 border-dashed border-slate-400 bg-transparent p-0.5 [&::-moz-color-swatch]:rounded-full [&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch]:rounded-full [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0"
          />
        </div>
        <Check label="Show Code Beside Track" checked={line.beside} onChange={beside => change({ beside })} />
        {line.beside && (
          <Fields>
            <Field label="Text beside the track">
              <input className={INPUT} value={line.besideText} placeholder={line.code} maxLength={40} onChange={e => change({ besideText: e.target.value }, 'beside')} />
            </Field>
          </Fields>
        )}
        {!line.branchOf && (
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={BUTTON} disabled={!canRestack(1)} onClick={() => edit(d => restackLine(d, line.id, 1))}>Bring Forward</button>
            <button type="button" className={BUTTON} disabled={!canRestack(-1)} onClick={() => edit(d => restackLine(d, line.id, -1))}>Send Back</button>
          </div>
        )}
      </Section>
      <BranchSection doc={doc} line={line} />
      <TrackStyle doc={doc} line={line} segment={segment} />
      <Section title="Station numbers">
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={`${BUTTON} px-1! whitespace-nowrap`} onClick={() => edit(d => numberStations(d, line.id))}>Number from Start</button>
          <button type="button" className={`${BUTTON} px-1! whitespace-nowrap`} onClick={() => edit(d => numberStations(d, line.id, true))}>Number from End</button>
        </div>
      </Section>
      {segment && <TrackPanel doc={doc} segment={segment} />}
      <div className="grid gap-2">
        <DeleteButton label="Delete Line" />
        {ownStations(doc, line.id).length > 0 && <DeleteButton label="Delete Line and Stations" onPress={() => deleteWithStations(line.id)} />}
      </div>
    </>
  )
}

function BranchSection({ doc, line }: { doc: MapDoc, line: Line }) {
  const main = mainId(line)
  const branches = doc.lines.filter(l => l.branchOf === line.id)
  // Only lines it would really stay a branch of.
  const hosts = useMemo(() => branchHosts(doc, line), [doc, line])
  return (
    <Section title="Branches">
      {hosts.length > 0 && (
        <Fields>
          <Field label="Branch of">
            <select className={`${INPUT} -mx-1`} value={line.branchOf ?? ''} onChange={e => edit(d => setBranch(d, line.id, e.target.value || null))}>
              <option value="">None, it's its own line</option>
              {hosts.map(l => <option key={l.id} value={l.id}>{[l.code, l.name].filter(Boolean).join(' · ')}</option>)}
            </select>
          </Field>
        </Fields>
      )}
      {line.branchOf && <Hint>Shares its code, colour and type with the whole line, so changing them here changes them everywhere</Hint>}
      {branches.length > 0 && (
        <ul className={LIST}>
          {branches.map(l => <li key={l.id}><LineButton line={l} /></li>)}
        </ul>
      )}
      <button type="button" className={BUTTON} onClick={() => startBranch(main)}>
        <GitBranchIcon weight="bold" size={16} />
        Draw Branch
      </button>
    </Section>
  )
}

function Crossings({ doc, crossings, canvas }: { doc: MapDoc, crossings: Crossing[], canvas: React.RefObject<CanvasHandle | null> }) {
  if (!crossings.length) return null
  const go = ({ line, node }: Crossing) => {
    set({ selection: { kind: 'line', id: line } })
    canvas.current?.show(node)
  }
  return (
    <Section title="Crossed stations">
      <ul className="divide-y-2 divide-amber-200/50 overflow-hidden rounded-xl bg-amber-50">
        {crossings.map(c => (
          <li key={`${c.line}:${c.node}`}>
            <button type="button" onClick={() => go(c)} className="flex w-full items-start gap-2.5 px-3 py-2.5 text-left text-sm font-semibold text-slate-800 hover:bg-amber-100 focus-visible:-outline-offset-2">
              <WarningIcon weight="fill" size={16} className="mt-0.5 shrink-0 text-amber-600" />
              <span className="min-w-0 wrap-break-word">{`${lineLabel(doc.lines.find(l => l.id === c.line)!)} crosses ${placeName(doc, c.node, 'an unnamed station')} without stopping`}</span>
            </button>
          </li>
        ))}
      </ul>
      <Hint>Bend the line so it crosses between stations</Hint>
    </Section>
  )
}

const LIST = 'divide-y-2 divide-stone-200/60 overflow-hidden rounded-xl bg-stone-100/80'

function LineButton({ line }: { line: Line }) {
  return (
    <button
      type="button"
      onClick={() => set({ selection: { kind: 'line', id: line.id } })}
      className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm font-bold text-slate-800 hover:bg-stone-200/50 focus-visible:-outline-offset-2"
    >
      <span className="grid min-w-7 place-items-center"><Roundel line={line} /></span>
      <span className="min-w-0 flex-1 truncate">{line.name}</span>
      <CaretRightIcon weight="bold" size={14} className="shrink-0 text-slate-600" />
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
      <Hint>{`Listed ${upright ? 'left to right' : 'top to bottom'}, with the line on the grid staying put and the others beside it`}</Hint>
      <ul className={LIST}>
        {shown.map((id, i) => {
          const line = doc.lines.find(l => l.id === id)!
          return (
            <li key={id} className="flex items-center gap-2 py-1.5 pl-3 pr-1.5">
              <Roundel line={line} />
              <label className="flex flex-1 items-center gap-2 text-sm font-semibold text-slate-800">
                <input type="radio" className="size-4" name="anchor" checked={anchor === id} onChange={() => write(shown, id)} />
                On the grid
              </label>
              <button type="button" className={SMALL} aria-label={`Move ${line.name} up the list`} disabled={i === 0} onClick={() => swap(i, i - 1)}><ArrowUpIcon weight="bold" size={16} /></button>
              <button type="button" className={SMALL} aria-label={`Move ${line.name} down the list`} disabled={i === shown.length - 1} onClick={() => swap(i, i + 1)}><ArrowDownIcon weight="bold" size={16} /></button>
            </li>
          )
        })}
      </ul>
      {byHand && <button type="button" className={BUTTON} onClick={() => edit(d => clearTrackOrder(d, nodes))}>Auto-Order Lines</button>}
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

const SCHEMA_ID_HELP = 'IDs for internal usage on your app'

function StationPanel({ doc, id, warnings }: { doc: MapDoc, id: string, warnings: React.ReactNode }) {
  const station = doc.nodes[id].station!
  // A branch shares the stop of the line it leaves.
  const lines = doc.lines.filter(l => l.path.includes(id) && !joins(doc, l, id))
  const numbers = new Set(lines.filter(l => !isRail(l.type) && l.numbers[id] && !l.skips.includes(id)).map(l => `${l.code}-${l.numbers[id]}`))
  return (
    <>
      <Header title={placeName(doc, id, 'Station')} kind="Station" lines={lines.filter(l => !l.skips.includes(id))} />
      {warnings}
      <Section title="Details">
        <Fields>
          <Field label="Name">
            <textarea
              className={TEXTAREA}
              rows={2}
              value={station.name}
              onChange={e => edit(d => updateStation(d, id, { name: e.target.value }), `station:${id}`)}
            />
          </Field>
          <Field label="Schema ID" help={SCHEMA_ID_HELP}>
            <input
              className={INPUT}
              aria-description={SCHEMA_ID_HELP}
              value={station.ref ?? ''}
              placeholder="Optional"
              onChange={e => edit(d => updateStation(d, id, { ref: e.target.value.trim() }), `ref:${id}`)}
            />
          </Field>
        </Fields>
        <Choice
          label="Status"
          options={[['open', 'Open'], ['closed', 'Closed'], ['planned', 'Planned']]}
          value={station.planned ? 'planned' : station.closed ? 'closed' : 'open'}
          onChange={status => edit(d => updateStation(d, id, { closed: status === 'closed', planned: status === 'planned' }))}
        />
      </Section>
      <Section title="Label position">
        <div className="flex gap-3">
          <div className="grid w-36 shrink-0 grid-cols-3 gap-1" role="group" aria-label="Label position">
            {[-1, 0, 1].flatMap(y => [-1, 0, 1].map((x) => {
              const side = SIDES.find(s => SIDE_VECTOR[s].x === x && SIDE_VECTOR[s].y === y)
              if (!side) {
                return (
                  <button
                    key="auto"
                    type="button"
                    aria-pressed={!station.pinned}
                    title="Auto-Place Label"
                    onClick={() => edit(d => unpinLabels(d, [id]))}
                    className="h-9 rounded-lg text-xs font-bold text-slate-600 hover:bg-stone-100 aria-pressed:bg-highlight aria-pressed:text-deep"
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
                  className={`h-9 rounded-lg bg-stone-100 hover:bg-stone-200 ${station.pinned ? CHOSEN : SUGGESTED}`}
                />
              )
            }))}
          </div>
          <div className="grid flex-1 gap-1">
            {SLANTS.map(([side, name]) => (
              <button
                key={side}
                type="button"
                aria-pressed={station.label === side}
                onClick={() => edit(d => updateStation(d, id, { label: side }))}
                className={`rounded-lg bg-stone-100 px-2 text-xs font-bold text-slate-700 hover:bg-stone-200 ${station.pinned ? CHOSEN : SUGGESTED}`}
              >
                {name}
              </button>
            ))}
          </div>
        </div>
      </Section>
      <Section title="Label text">
        <Choice
          label="Alignment"
          options={ALIGNS}
          value={station.align ?? 'auto'}
          onChange={align => edit(d => updateStation(d, id, { align: align === 'auto' ? null : align }))}
        />
        {numbers.size === 1 && (
          <Check label="Number on Its Own Row" checked={!!station.numberAbove} onChange={numberAbove => edit(d => updateStation(d, id, { numberAbove }))} />
        )}
      </Section>
      <Section title="Lines">
        {!lines.length && <Hint>Draw a line through it to connect it</Hint>}
        <ul className={LIST}>
          {lines.map(l => (
            <li key={l.id} className="flex flex-wrap items-center gap-x-2.5 px-3 py-2">
              <Roundel line={l} />
              <Check label="Stop Here" checked={!l.skips.includes(id)} onChange={stops => edit(d => setSkips(d, l.id, id, !stops))} />
              <input
                className="w-16 rounded-lg bg-white px-2 py-1.5 text-center text-sm font-bold text-slate-800 tabular-nums placeholder:font-semibold placeholder:text-slate-500 disabled:opacity-40"
                aria-label={`Station number on ${l.name}`}
                placeholder="No."
                maxLength={4}
                disabled={l.skips.includes(id)}
                value={l.numbers[id] ?? ''}
                onChange={e => edit(d => setNumber(d, l.id, id, e.target.value), `number:${l.id}:${id}`)}
              />
              {!isRail(l.type) && !l.skips.includes(id) && (
                <select
                  className="mt-1 w-full rounded-lg bg-white px-2 py-1.5 text-sm font-semibold text-slate-800"
                  aria-label={`Direction ${l.name} stops in`}
                  value={l.oneWay[id] ?? 'both'}
                  onChange={e => edit(d => setOneWay(d, l.id, id, e.target.value === 'both' ? null : e.target.value as 'forward' | 'back'))}
                >
                  <option value="both">Stops both ways</option>
                  <option value="forward">{`Only towards ${towards(doc, l, id, 1)}`}</option>
                  <option value="back">{`Only towards ${towards(doc, l, id, -1)}`}</option>
                </select>
              )}
              {!l.skips.includes(id) && (
                <label className="mt-1 flex w-full items-center gap-2.5 text-sm font-semibold text-slate-800">
                  Badges
                  <input
                    className="min-w-0 flex-1 rounded-lg bg-white px-2 py-1.5 font-bold placeholder:font-semibold placeholder:text-slate-500"
                    aria-label={`Badges for ${l.name} here`}
                    placeholder="Routes ending here"
                    maxLength={40}
                    value={l.badgesAt[id] ?? ''}
                    onChange={e => edit(d => setBadgesAt(d, l.id, id, e.target.value), `badges:${l.id}:${id}`)}
                  />
                </label>
              )}
              {l.beside && l.path.includes(id) && (
                <label className="mt-1 flex w-full items-center gap-2.5 text-sm font-semibold text-slate-800">
                  Codes
                  <input
                    className="min-w-0 flex-1 rounded-lg bg-white px-2 py-1.5 font-bold placeholder:font-semibold placeholder:text-slate-500"
                    aria-label={`Codes beside ${l.name} from here`}
                    placeholder="Beside track from here"
                    maxLength={40}
                    value={l.besideAt[id] ?? ''}
                    onChange={e => edit(d => setBesideAt(d, l.id, id, e.target.value), `codes:${l.id}:${id}`)}
                  />
                </label>
              )}
            </li>
          ))}
        </ul>
      </Section>
      <DeleteButton label="Delete Station" />
    </>
  )
}

const FILLS: [AreaKind, string][] = [['water', 'Water'], ['park', 'Park'], ['countryside', 'Countryside'], ['land', 'Land'], ['landmark', 'Landmark area'], ['airport', 'Airport area']]
const RIVER_WIDTHS: [string, string][] = [['20', 'Thin'], ['40', 'Medium'], ['80', 'Wide']]
const TEXT_NAMES: Record<TextStyle, string> = { district: 'District name', water: 'Water name', place: 'Place name', note: 'Note' }
const TURNS: [string, string][] = [['0', 'Level'], ['45', 'Slanted'], ['90', 'Upright']]

function AreaPanel({ doc, area }: { doc: MapDoc, area: Area }) {
  const index = doc.areas.indexOf(area)
  const title = area.kind === 'river' ? 'River' : area.kind === 'border' ? 'City Border' : area.kind === 'connection' ? 'Connection Area' : 'Area'
  return (
    <>
      <Header title={title} />
      <Section title="Details">
        {area.kind === 'river' && (
          <Choice label="Width" options={RIVER_WIDTHS} value={String(area.width)} onChange={w => edit(d => updateArea(d, area.id, { width: Number(w) }))} />
        )}
        {area.kind === 'connection'
          ? <Hint>For stations close enough to walk between, where you leave one to reach the other</Hint>
          : (
              <>
                {!isStrip(area.kind) && (
                  <Fields>
                    <Field label="Kind">
                      <select className={`${INPUT} -mx-1`} value={area.kind} onChange={e => edit(d => updateArea(d, area.id, { kind: e.target.value as AreaKind }))}>
                        {FILLS.map(([kind, name]) => <option key={kind} value={kind}>{name}</option>)}
                      </select>
                    </Field>
                  </Fields>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" className={BUTTON} disabled={!doc.areas[index + 1]} onClick={() => edit(d => restackArea(d, area.id, 1))}>Bring Forward</button>
                  <button type="button" className={BUTTON} disabled={!doc.areas[index - 1]} onClick={() => edit(d => restackArea(d, area.id, -1))}>Send Back</button>
                </div>
                <Hint>Drag the small dot on a side to add a corner there</Hint>
              </>
            )}
      </Section>
      <DeleteButton label={`Delete ${title}`} whole />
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
      <Header title={TEXT_NAMES[text.style]} />
      <Section title="Details">
        <Fields>
          <Field label="Text">
            <textarea ref={field} className={TEXTAREA} rows={2} value={text.text} onChange={e => edit(d => updateText(d, text.id, { text: e.target.value }), `text:${text.id}`)} />
          </Field>
          <Field label="Style">
            <select className={`${INPUT} -mx-1`} value={text.style} onChange={e => edit(d => updateText(d, text.id, { style: e.target.value as TextStyle }))}>
              {Object.entries(TEXT_NAMES).map(([style, name]) => <option key={style} value={style}>{name}</option>)}
            </select>
          </Field>
        </Fields>
        <Choice label="Direction" options={TURNS} value={String(text.turn)} onChange={t => edit(d => updateText(d, text.id, { turn: Number(t) as MapText['turn'] }))} />
      </Section>
      <DeleteButton label="Delete Text" />
    </>
  )
}

function IconPanel({ icon }: { icon: MapIcon }) {
  return (
    <>
      <Header title={ICON_LABELS[icon.icon]} kind="Icon" />
      <Section title="Change to">
        <div className="grid grid-cols-6 gap-1" role="group" aria-label="Icon">
          {ICON_NAMES.map(name => (
            <button
              key={name}
              type="button"
              title={ICON_LABELS[name]}
              aria-label={ICON_LABELS[name]}
              aria-pressed={icon.icon === name}
              onClick={() => edit(d => updateIcon(d, icon.id, { icon: name }))}
              className="grid aspect-square place-items-center rounded-xl hover:bg-stone-100 aria-pressed:bg-highlight aria-pressed:ring-2 aria-pressed:ring-brand"
            >
              <MapGlyph icon={name} />
            </button>
          ))}
        </div>
      </Section>
      <DeleteButton label="Delete Icon" />
    </>
  )
}

/** `whole` deletes an area even while one of its corners is chosen. */
function DeleteButton({ label, whole, onPress }: { label: string, whole?: boolean, onPress?: () => void }) {
  const { selection } = useEditor()
  const press = () => {
    if (onPress) return onPress()
    if (whole && selection?.kind === 'area') set({ selection: { kind: 'area', id: selection.id } })
    deleteSelection()
  }
  return (
    <button type="button" className="flex items-center justify-center gap-1.5 rounded-xl bg-rose-50 px-3 py-2.5 text-sm font-bold text-rose-700 transition-transform duration-150 ease-ios-spring hover:bg-rose-100 active:scale-[0.97]" onClick={press}>
      <TrashIcon weight="bold" size={16} />
      {label}
    </button>
  )
}

function SheetSection({ doc: { name, sheet } }: { doc: MapDoc }) {
  const change = (c: Partial<Sheet>, tag = '') => edit(d => ({ ...d, sheet: { ...d.sheet, ...c } }), tag)
  return (
    <Section title="Title and legend">
      <Check label="Show Title and Legend" checked={sheet.shown} onChange={shown => change({ shown })} />
      {sheet.shown && (
        <Fields>
          <Field label="Title">
            <input className={INPUT} value={sheet.title} placeholder={name} onChange={e => change({ title: e.target.value }, 'title')} />
          </Field>
          <Field label="Subtitle">
            <input className={INPUT} value={sheet.subtitle} onChange={e => change({ subtitle: e.target.value }, 'subtitle')} />
          </Field>
        </Fields>
      )}
    </Section>
  )
}

function MapPanel({ doc, warnings, canvas }: { doc: MapDoc, warnings: React.ReactNode, canvas: React.RefObject<CanvasHandle | null> }) {
  return (
    <>
      <Section title="Map">
        <Fields>
          <Field label="Name">
            <input className={INPUT} value={doc.name} onChange={e => edit(d => ({ ...d, name: e.target.value }), 'map')} />
          </Field>
        </Fields>
        {Object.values(doc.nodes).some(n => n.station?.pinned) && (
          <button type="button" className={BUTTON} onClick={() => edit(d => unpinLabels(d))}>Auto-Place Labels</button>
        )}
      </Section>
      {warnings}
      <SheetSection doc={doc} />
      <Section title="Lines">
        {doc.lines.length
          ? (
              <ul className={LIST}>
                {doc.lines.filter(l => !l.branchOf).toReversed().flatMap(main => familyOf(doc, main).sort((a, b) => Number(!!a.branchOf) - Number(!!b.branchOf))).map(l => (
                  <li key={l.id} className={l.branchOf && '*:pl-8'}><LineButton line={l} /></li>
                ))}
              </ul>
            )
          : (
              <Hint>Pick Draw Line and click where the stations go, or add the stations first and connect them</Hint>
            )}
      </Section>
      {!doc.lines.length && !Object.keys(doc.nodes).length && (
        <Section title="Open an example">
          <ul className={LIST}>
            {EXAMPLES.map(example => (
              <li key={example.name}>
                <button
                  type="button"
                  onClick={() => void openExample(example, () => canvas.current?.fit())}
                  className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-slate-800 hover:bg-stone-200/50 focus-visible:-outline-offset-2"
                >
                  <span className="grid min-w-0 flex-1">
                    <span className="truncate text-sm font-bold">{example.name}</span>
                    <span className="truncate text-xs text-slate-600">{example.about}</span>
                  </span>
                  <CaretRightIcon weight="bold" size={14} className="shrink-0 text-slate-600" />
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  )
}

export default function Panel({ canvas }: { canvas: React.RefObject<CanvasHandle | null> }) {
  const { history: { present: doc }, selection, tool, newType, draft } = useEditor()
  const line = selection?.kind === 'line' ? doc.lines.find(l => l.id === selection.id) : undefined
  const node = selection?.kind === 'node' ? doc.nodes[selection.id] : undefined
  const area = selection?.kind === 'area' ? doc.areas.find(a => a.id === selection.id) : undefined
  const text = selection?.kind === 'text' ? doc.texts.find(t => t.id === selection.id) : undefined
  const icon = selection?.kind === 'icon' ? doc.icons.find(i => i.id === selection.id) : undefined
  const crossings = useMemo(() => crossingsOf(doc), [doc])
  const warnings = (of?: string) => <Crossings doc={doc} crossings={of ? crossings.filter(c => c.line === of || c.node === of) : crossings} canvas={canvas} />
  return (
    <aside key={selection ? JSON.stringify([selection.kind, 'id' in selection && selection.id]) : 'map'} aria-label="Details" className={`${FLOATING} absolute right-3 top-3 grid max-h-[calc(100%-1.5rem)] w-84 content-start gap-6 overflow-y-auto p-5`} style={{ scrollbarWidth: 'thin' }}>
      {!selection && <h2 className="sr-only">Map</h2>}
      {tool === 'line' && !line && !draft && (
        <Section title="New line">
          <TypePicker value={newType} onChange={type => set({ newType: type })} />
        </Section>
      )}
      {line && <LinePanel doc={doc} line={line} segment={selection?.kind === 'line' ? selection.segment : undefined} warnings={warnings(line.id)} />}
      {node?.station && <StationPanel doc={doc} id={node.id} warnings={warnings(node.id)} />}
      {node && !node.station && (
        <>
          <Header title="Bend" />
          <Hint>Drag it to reshape the line</Hint>
          <DeleteButton label="Delete Bend" />
        </>
      )}
      {selection?.kind === 'link' && (
        <>
          <Header title="Link" />
          <DeleteButton label="Delete Link" />
        </>
      )}
      {area && <AreaPanel doc={doc} area={area} />}
      {text && <TextPanel key={text.id} text={text} />}
      {icon && <IconPanel icon={icon} />}
      {!selection && <MapPanel doc={doc} warnings={warnings()} canvas={canvas} />}
    </aside>
  )
}
