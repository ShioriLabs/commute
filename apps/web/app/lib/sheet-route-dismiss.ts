/**
 * Where /fare goes when it closes: back when opened from the app, nowhere when opened directly.
 * Never home; that broke FDTJ's embed, where Headless UI closes by itself.
 */

export interface DismissContext {
  /** `window.history.length`. */
  historyLength: number
  /** True in an iframe. */
  embedded: boolean
}

/** Never go to `/`. */
export type DismissAction = 'back' | 'stay'

/** 1 means nothing behind. Not exact, since browsers cap it. */
const NO_HISTORY_BEHIND = 1

export function resolveDismiss(context: DismissContext): DismissAction {
  // Never navigate inside someone's page.
  if (context.embedded) return 'stay'
  if (context.historyLength <= NO_HISTORY_BEHIND) return 'stay'
  return 'back'
}

/** Reads the browser. `resolveDismiss` stays pure. */
export function readDismissContext(): DismissContext {
  return {
    historyLength: window.history.length,
    // Can throw across origins. Treat that as embedded.
    embedded: (() => {
      try {
        return window.self !== window.top
      } catch {
        return true
      }
    })()
  }
}
