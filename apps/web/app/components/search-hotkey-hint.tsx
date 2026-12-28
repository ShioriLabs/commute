import clsx from 'clsx'
import { useMapShortcut } from '~/lib/shortcuts'

const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform)

export const KBD_CLASS = 'shrink-0 rounded-md px-1.5 py-0.5 font-sans text-xs font-bold'
/** Hidden without a mouse, which usually means no keyboard. */
const HINT_CLASS = `hidden lg:pointer-fine:inline-block pointer-events-none ${KBD_CLASS}`

export const SEARCH_KEYS = () => (isMac() ? '⌘K' : 'Ctrl K')

/** "Ctrl K" in a desktop search box, for the console. */
export default function SearchHotkeyHint({ className }: { className?: string }) {
  return <kbd aria-hidden className={clsx(HINT_CLASS, className)}>{SEARCH_KEYS()}</kbd>
}

/** "M" on the map card, unless it's turned off. */
export function MapHotkeyHint({ className }: { className?: string }) {
  return useMapShortcut() ? <kbd aria-hidden className={clsx(HINT_CLASS, className)}>M</kbd> : null
}
