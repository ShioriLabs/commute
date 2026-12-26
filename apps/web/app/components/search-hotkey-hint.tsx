import clsx from 'clsx'

const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform)

/** "Ctrl K" in a desktop search box, for the console. Hidden without a mouse, which usually means no keyboard. */
export default function SearchHotkeyHint({ className }: { className?: string }) {
  return (
    <kbd aria-hidden className={clsx('hidden lg:pointer-fine:inline-block shrink-0 rounded-md px-1.5 py-0.5 font-sans text-xs font-bold pointer-events-none', className)}>
      {isMac() ? '⌘K' : 'Ctrl K'}
    </kbd>
  )
}
