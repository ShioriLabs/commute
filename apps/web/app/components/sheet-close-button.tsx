import clsx from 'clsx'
import { XIcon } from '@phosphor-icons/react'

/** The X: page-sized in the floating header, so it lands on the page's X at full. */
export default function SheetCloseButton({ docked, onClick, label }: { docked?: boolean, onClick: () => void, label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={clsx(
        'shrink-0 rounded-full flex items-center justify-center text-slate-700 hover:bg-slate-100 cursor-pointer',
        docked ? 'floating-header-close w-8 h-8' : 'w-9 h-9'
      )}
    >
      <XIcon weight="bold" className={docked ? 'w-6 h-6' : 'w-5 h-5'} />
    </button>
  )
}
