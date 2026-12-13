import { ArrowSquareOutIcon, CaretRightIcon } from '@phosphor-icons/react'
import type { MouseEvent, ReactNode } from 'react'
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

/** A box of settings rows; boxes stacked with a gap stand in for section titles. */
export function SettingsGroup({ children }: { children: ReactNode }) {
  return <ul className="mx-4 rounded-2xl bg-stone-100 divide-y divide-white overflow-hidden">{children}</ul>
}

export default function SettingsItem(props: Props) {
  const pane = usePane()
  // Inside desktop home's pane, settings pages open in the pane too.
  const openInPane = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!pane || typeof props.to !== 'string' || !paneHandles(props.to)) return
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    pane.open(props.to)
  }

  // Outbound links leave the app entirely, so they get the standard
  // external-link affordance instead of the chevron and open in a new context
  // — an installed PWA has no back button to return with otherwise.
  if (props.href !== undefined) {
    return (
      <li>
        <a href={props.href} target="_blank" rel="noreferrer" className={ITEM_CLASS_NAME}>
          {props.children}
          <ArrowSquareOutIcon weight="bold" className="ml-auto w-4 h-4 shrink-0 text-slate-400" />
        </a>
      </li>
    )
  }

  return (
    <li>
      <Link to={props.to} className={ITEM_CLASS_NAME} onClick={openInPane}>
        {props.children}
        <CaretRightIcon weight="bold" className="ml-auto w-4 h-4 shrink-0 text-slate-400" />
      </Link>
    </li>
  )
}
