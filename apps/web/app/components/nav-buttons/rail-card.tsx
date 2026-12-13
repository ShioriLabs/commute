import type { ReactNode } from 'react'
import clsx from 'clsx'

/*
 * A rail card face without the sheet morph, for desktop home where the card
 * opens the right pane instead. Same shape as SheetButton's card; `active`
 * marks the card whose page the pane is showing.
 */
export default function RailCard({ title, subtitle, icon, ariaLabel, active, onClick, className }: {
  title: string
  subtitle: ReactNode
  icon: ReactNode
  ariaLabel: string
  active?: boolean
  onClick: () => void
  className?: string
}) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      aria-current={active ? 'page' : undefined}
      onClick={onClick}
      className={clsx(
        'p-4 rounded-xl shadow-2xs w-full h-32 border-2 flex flex-col relative overflow-clip select-none text-left cursor-pointer scale-100 lg:hover:scale-105 transition-[transform,border-color,background-color] transform-gpu ease-in-out',
        active ? 'bg-rose-50 border-[#F55875]' : 'bg-white border-rose-50',
        className
      )}
    >
      <div className={clsx('absolute -bottom-5 -right-5 rounded-full p-4 z-[1]', active ? 'bg-white' : 'bg-slate-100')}>
        {icon}
      </div>
      <b className="z-[2]">{title}</b>
      <span className="leading-tight z-[2]">{subtitle}</span>
    </button>
  )
}
