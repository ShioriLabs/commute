import { Link, type LinkProps } from 'react-router'
import { usePaneStack } from './context'
import { paneUrl, type PaneDescriptor } from './model'
import { resolveExit } from '~/lib/exit-links'

interface PaneLinkProps extends Omit<LinkProps, 'to'> {
  pane: PaneDescriptor
  /** Runs only on an accepted push. Never use onClick for this; it also fires for new tabs. */
  onPushed?: (pane: PaneDescriptor) => void
}

/**
 * Push a card where there is a deck, navigate elsewhere. Keep it a real link. In the lite build,
 * link to the full app.
 */
export default function PaneLink({ pane, onClick, onPushed, children, ...rest }: PaneLinkProps) {
  const stack = usePaneStack()
  const exit = resolveExit(paneUrl(pane))

  if (exit.kind === 'external') {
    return (
      <a href={exit.href} target="_blank" rel="noopener" {...rest}>
        {children}
      </a>
    )
  }

  return (
    <Link
      to={paneUrl(pane)}
      onClick={(event) => {
        onClick?.(event)
        if (event.defaultPrevented) return
        if (!stack?.canPush) return
        // Anything but a plain left click is a real navigation.
        if (event.button !== 0) return
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        // A refused push navigates.
        if (stack.push(pane, event.currentTarget)) {
          event.preventDefault()
          onPushed?.(pane)
        }
      }}
      {...rest}
    >
      {children}
    </Link>
  )
}
