import { ArrowSquareOutIcon, CaretRightIcon } from '@phosphor-icons/react'
import { createContext, useContext, type MouseEvent, type ReactNode } from 'react'
import clsx from 'clsx'
import { paneHandles, usePane } from '~/components/desktop-pane'
import type { To } from 'react-router'
import { Link } from 'react-router'

// Either an in-app route or an outbound URL, never both.
type Props = {
  children: ReactNode
} & (
  | { to: To, href?: never }
  | { href: string, to?: never }
)

const ITEM_CLASS_NAME = 'px-4 py-3.5 text-base font-semibold w-full flex items-center gap-3'

/*
 * Set by the desktop Settings panel: rows swap the pane's page in place
 * (`select`) instead of pushing, and the row whose page is showing is marked.
 */
export const SettingsListContext = createContext<{ select: (path: string) => void, activePath: string | null } | null>(null)

/** A box of settings rows; boxes stacked with a gap stand in for section titles. */
export function SettingsGroup({ children }: { children: ReactNode }) {
  // Flush in the desktop panel, whose edges the rail cards already set.
  const inPanel = useContext(SettingsListContext) !== null
  return <ul className={clsx('rounded-2xl bg-stone-100 divide-y divide-ground overflow-hidden', !inPanel && 'mx-4')}>{children}</ul>
}

export default function SettingsItem(props: Props) {
  const pane = usePane()
  const list = useContext(SettingsListContext)
  const to = typeof props.to === 'string' ? props.to : null
  // Its page, or one under it (Legal for Kebijakan Privasi), is the pane's.
  const active = !!(list && to && list.activePath && (list.activePath === to || list.activePath.startsWith(`${to}/`)))
  // Inside desktop home, settings pages open in the pane: swapped in place from
  // the panel's list, pushed from a page in the pane (Legal → Kebijakan Privasi).
  const openInPane = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!pane || !to || !paneHandles(to)) return
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    if (list) list.select(to)
    else pane.open(to)
  }

  // Outbound links leave the app entirely, so they get the standard
  // external-link affordance instead of the chevron and open in a new context
  // — an installed PWA has no back button to return with otherwise.
  if (props.href !== undefined) {
    return (
      <li>
        <a href={props.href} target="_blank" rel="noreferrer" className={ITEM_CLASS_NAME}>
          {props.children}
          <ArrowSquareOutIcon weight="bold" className="ml-auto w-4 h-4 shrink-0 text-slate-500" />
        </a>
      </li>
    )
  }

  return (
    <li>
      <Link
        to={props.to}
        aria-current={active ? 'page' : undefined}
        className={clsx(ITEM_CLASS_NAME, 'transition-colors duration-200', active && 'bg-rose-100 text-rose-800')}
        onClick={openInPane}
      >
        {props.children}
        <CaretRightIcon weight="bold" className="ml-auto w-4 h-4 shrink-0 text-slate-500" />
      </Link>
    </li>
  )
}
