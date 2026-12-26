import clsx from 'clsx'

/** One of a few, all visible. */
export default function Segmented<T extends string>({ label, options, value, onChange }: {
  label: string
  options: Array<{ value: T, label: string }>
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex p-1 gap-1 rounded-xl bg-stone-100">
      {options.map(option => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          onClick={() => onChange(option.value)}
          className={clsx(
            'flex-1 min-w-0 rounded-lg px-2 py-2 text-sm font-bold cursor-pointer transition-colors duration-150',
            option.value === value ? 'bg-raised text-pink-700 shadow-sm' : 'text-slate-600'
          )}
        >
          { option.label }
        </button>
      ))}
    </div>
  )
}
