/**
 * Rebuilds a lost WebGL context, once visible and with a backoff. Building too early returns null.
 * Gives up on purpose, since browsers block pages that keep trying.
 */

export type RecoveryState =
  // Healthy.
  | 'idle'
  // Lost, waiting to be visible.
  | 'lost'
  // Waiting out the backoff.
  | 'armed'
  // Rebuilding.
  | 'attempting'
  // Gave up. Only reset() leaves this.
  | 'fatal'

/** One entry per attempt. */
export const RECOVERY_BACKOFF_MS = [250, 750, 2000, 5000, 10000]
export const MAX_RECOVERY_ATTEMPTS = RECOVERY_BACKOFF_MS.length
/** A context must last this long to reset the count. */
export const RECOVERY_STABLE_MS = 30_000

export interface RecoveryController {
  state(): RecoveryState
  attempts(): number
  /** The context is gone. Safe to call twice; two detectors report the same loss. */
  notifyLost(): void
  /** The page is visible again. */
  notifyVisible(): void
  /** The rebuild worked. */
  notifyAttemptSucceeded(): void
  /** The rebuild failed. */
  notifyAttemptFailed(): void
  /** Start over, from the retry button. */
  reset(): void
  /** Use as a pair in an effect. React can run it again without unmounting, so it must also resume. */
  activate(): void
  deactivate(): void
}

export interface RecoveryDeps {
  /** Build a new renderer, then report success or failure. */
  rebuild(): void
  isPageVisible(): boolean
  onStateChange?(state: RecoveryState): void
  /** For tests. */
  setTimer?(fn: () => void, ms: number): number
  clearTimer?(id: number): void
}

export function createRecoveryController(deps: RecoveryDeps): RecoveryController {
  const setTimer = deps.setTimer ?? ((fn, ms) => window.setTimeout(fn, ms))
  const clearTimer = deps.clearTimer ?? ((id: number) => window.clearTimeout(id))

  let state: RecoveryState = 'idle'
  let attempts = 0
  let timer: number | null = null
  // True, so a loss before the effect isn't missed.
  let active = true

  function transition(next: RecoveryState) {
    if (state === next) return
    state = next
    deps.onStateChange?.(next)
  }

  function cancelTimer() {
    if (timer === null) return
    clearTimer(timer)
    timer = null
  }

  function arm() {
    cancelTimer()
    transition('armed')
    const delay = RECOVERY_BACKOFF_MS[Math.min(attempts, RECOVERY_BACKOFF_MS.length - 1)]
    timer = setTimer(() => {
      timer = null
      if (!active) return
      transition('attempting')
      deps.rebuild()
    }, delay)
  }

  /** Try now, or wait to be visible. */
  function scheduleOrPark() {
    if (deps.isPageVisible()) {
      arm()
      return
    }
    cancelTimer()
    transition('lost')
  }

  return {
    state: () => state,
    attempts: () => attempts,

    notifyLost() {
      if (!active) return
      // Already recovering, or gave up.
      if (state !== 'idle') return
      scheduleOrPark()
    },

    notifyVisible() {
      if (!active) return
      if (state !== 'lost') return
      arm()
    },

    notifyAttemptSucceeded() {
      if (!active) return
      cancelTimer()
      transition('idle')
      // Never reset the count here, or a flapping context retries forever.
      if (attempts > 0) {
        timer = setTimer(() => {
          timer = null
          attempts = 0
        }, RECOVERY_STABLE_MS)
      }
    },

    notifyAttemptFailed() {
      if (!active) return
      attempts += 1
      if (attempts >= MAX_RECOVERY_ATTEMPTS) {
        cancelTimer()
        transition('fatal')
        return
      }
      scheduleOrPark()
    },

    reset() {
      if (!active) return
      attempts = 0
      cancelTimer()
      transition('idle')
    },

    activate() {
      active = true
      // Resume; a loss may have come while inactive.
      if (state === 'lost' || state === 'armed') scheduleOrPark()
    },

    deactivate() {
      active = false
      cancelTimer()
    }
  }
}
