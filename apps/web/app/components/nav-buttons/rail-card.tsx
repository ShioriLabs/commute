import type { ReactNode } from 'react'
import clsx from 'clsx'

/** A rail card without the morph, for desktop home. Same shape as SheetButton's card. */
export default function RailCard({ title, subtitle, icon, onClick, onIntent, accent = false, className, hint }: {
  title: string
  subtitle: ReactNode
  icon: ReactNode
  onClick: () => void
  /** On hover or focus, to warm what the click needs. */
  onIntent?: () => void
  /** The primary card's pink face. */
  accent?: boolean
  className?: string
  /** Top right, such as a key hint. */
  hint?: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      onPointerEnter={onIntent}
      onFocus={onIntent}
      className={clsx(
        'p-4 rounded-xl shadow-2xs w-full h-32 border-2 flex flex-col relative overflow-clip select-none text-left cursor-pointer scale-100 lg:hover:scale-105 transition-[scale] duration-200 transform-gpu ease-in-out',
        accent ? 'bg-brand text-white border-brand' : 'bg-paper border-card-edge',
        className
      )}
    >
      <div className={clsx('absolute -bottom-5 -right-5 rounded-full p-4 z-[1]', accent ? 'bg-white/20' : 'bg-slate-100')}>
        {icon}
      </div>
      {hint ? <span className="absolute top-3 right-3 z-[2] leading-none">{hint}</span> : null}
      <b className="z-[2]">{title}</b>
      <span className="leading-tight z-[2]">{subtitle}</span>
    </button>
  )
}
