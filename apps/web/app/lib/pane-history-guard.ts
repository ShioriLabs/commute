/*
 * Desktop home's pane pushes one history entry per page ({ desktopPane: path }).
 * A pop onto one of them must reach the pane and NOT React Router, which would
 * navigate to the real route and leave home. Listeners on window run in
 * registration order whatever their capture flag, so this one is registered at
 * module load from root.tsx, before the router starts listening, and stops the
 * event while a pane is there to take it. With no pane mounted (home has gone),
 * the router handles the pop as a normal navigation.
 */

type PaneHandler = (path: string, depth: number) => void

let handler: PaneHandler | null = null

export function setPaneHistoryHandler(next: PaneHandler | null): void {
  handler = next
}

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', (event) => {
    const path: unknown = event.state?.desktopPane
    if (typeof path !== 'string' || !handler) return
    event.stopImmediatePropagation()
    handler(path, Number(event.state?.desktopPaneDepth) || 1)
  })
}
