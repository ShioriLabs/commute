import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { useOpenRoute } from '~/hooks/open-route'
import { IS_LITE } from '~/lib/build-mode'
import type { RouteAsk } from '~/lib/open-place'

interface Props {
  ask: RouteAsk
  /** The same route on /fare, for new tabs, copied links and Lite, which has no Temukan. */
  to: string
  className?: string
  children: ReactNode
}

/** Opens a route in Temukan. */
export default function RouteLink({ ask, to, className, children }: Props) {
  const openRoute = useOpenRoute()
  return (
    <Link
      to={to}
      className={className}
      onClick={(event) => {
        if (IS_LITE || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        event.preventDefault()
        openRoute(ask)
      }}
    >
      {children}
    </Link>
  )
}
