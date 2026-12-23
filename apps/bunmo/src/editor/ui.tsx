import { edgeOf, isRail, textOn, type Line } from '@commute/bunmo-renderer/editor'

export const BUTTON = 'flex items-center justify-center gap-1.5 rounded-xl border-2 border-stone-200/60 bg-white px-3 py-2 text-sm font-bold text-slate-800 transition-transform duration-150 ease-ios-spring hover:bg-stone-50 enabled:active:scale-[0.97] disabled:opacity-40'
export const PRIMARY = 'flex items-center justify-center gap-1.5 rounded-xl bg-brand px-4 py-2.5 text-sm font-bold text-slate-900 transition-transform duration-150 ease-ios-spring active:scale-[0.97]'
export const SMALL = 'grid size-8 shrink-0 place-items-center rounded-full text-slate-600 enabled:hover:bg-stone-200/70 disabled:opacity-30'
export const FLOATING = 'rounded-2xl bg-white/90 shadow-lg inset-ring inset-ring-black/5 backdrop-blur'
/** Inside a Field, which draws the box around it. */
export const INPUT = 'w-full min-w-0 bg-transparent py-2.5 text-sm font-bold text-slate-800 outline-none placeholder:font-semibold placeholder:text-slate-500'

/** Grows with its text. */
export const TEXTAREA = `${INPUT} resize-none field-sizing-content`

/** One box around several fields, like Dari and Ke. */
export function Fields({ children }: { children: React.ReactNode }) {
  return <div className="divide-y-2 divide-stone-200/60 overflow-hidden rounded-xl border-2 border-stone-200/40 bg-stone-100/80">{children}</div>
}

/** `help` shows on hover. */
export function Field({ label, help, children }: { label: string, help?: string, children: React.ReactNode }) {
  return (
    <label title={help} className="flex items-start gap-3 px-3.5 first:rounded-t-[10px] last:rounded-b-[10px] transition-colors focus-within:bg-white has-focus-visible:inset-ring-2 has-focus-visible:inset-ring-deep/60">
      <span className="w-20 shrink-0 py-2.5 text-sm font-semibold text-slate-600">
        <span className={help && 'cursor-help underline decoration-slate-400 decoration-dotted underline-offset-4'}>{label}</span>
      </span>
      {children}
    </label>
  )
}

export function Section({ title, children }: { title: string, children: React.ReactNode }) {
  return (
    <section className="grid gap-2.5">
      <h3 className="text-sm font-semibold text-slate-600">{title}</h3>
      {children}
    </section>
  )
}

export function Hint({ children }: { children: React.ReactNode }) {
  return <p className="px-1 text-xs leading-relaxed text-slate-600">{children}</p>
}

export function Check({ label, checked, onChange }: { label: string, checked: boolean, onChange: (checked: boolean) => void }) {
  return (
    <label className="flex flex-1 items-center gap-2.5 text-sm font-semibold text-slate-800">
      <input type="checkbox" className="size-4 shrink-0" checked={checked} onChange={e => onChange(e.target.checked)} />
      {label}
    </label>
  )
}

export function Choice<T extends string>({ label, options, value, onChange }: { label: string, options: [T, string][], value: T | null, onChange: (value: T) => void }) {
  return (
    <div className="flex gap-1 rounded-xl bg-stone-100 p-1" role="group" aria-label={label}>
      {options.map(([type, name]) => (
        <button
          key={type}
          type="button"
          aria-pressed={value === type}
          onClick={() => onChange(type)}
          className="min-w-0 flex-1 rounded-lg px-2 py-2 text-sm font-bold text-slate-600 transition-colors duration-150 aria-pressed:bg-white aria-pressed:text-deep aria-pressed:shadow-sm"
        >
          {name}
        </button>
      ))}
    </div>
  )
}

/** Filled for buses and ringed for rail, as on the map. */
export function Roundel({ line, large = false }: { line: Pick<Line, 'code' | 'color' | 'type'>, large?: boolean }) {
  const { code, color, type } = line
  const filled = !isRail(type)
  const wide = code.length > 2
  const edge = edgeOf(color)
  const face = code.length > 1 ? 'font-roundel-narrow' : 'font-roundel'
  const size = large ? `h-9 min-w-9 ${wide ? 'text-sm' : 'text-lg'}` : `h-6 min-w-6 ${wide ? 'text-[10px]' : 'text-[13px]'}`
  return (
    <span
      aria-hidden
      className={`grid shrink-0 place-items-center rounded-full leading-none font-bold ${face} ${size} ${filled ? (wide ? 'px-1.5' : '') : `bg-white text-slate-900 ${large ? 'border-[5px]' : 'border-[3.5px]'}`}`}
      style={{ ...filled ? { background: color, color: textOn(color) } : { borderColor: color }, ...edge && { boxShadow: `0 0 0 1px ${edge}${filled ? '' : `, inset 0 0 0 1px ${edge}`}` } }}
    >
      {code}
    </span>
  )
}
