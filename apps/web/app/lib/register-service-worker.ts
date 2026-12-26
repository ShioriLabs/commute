/**
 * Register the service worker and pick up new ones, or a broken one stays forever. Takes its
 * dependencies, for tests.
 */

/** Shared with app/lib/boot-watchdog.ts. sessionStorage, so one broken deploy can't block recovery later. */
export const RECOVERY_STORAGE_KEY = 'commute:boot-recovery'

/** More than this is a loop. */
export const MAX_RELOADS_PER_SESSION = 2

/** mobile Safari fires visibilitychange on every app switch. */
export const UPDATE_THROTTLE_MS = 60_000

export interface RegistrationLike {
  update: () => Promise<unknown>
}

export interface ServiceWorkerDeps {
  /** False in dev, or without support. */
  enabled: boolean
  register: () => Promise<RegistrationLike>
  /** Whether a worker already ran this page. */
  hasController: () => boolean
  onControllerChange: (handler: () => void) => void
  onVisibilityChange: (handler: () => void) => void
  isPageVisible: () => boolean
  reload: () => void
  now: () => number
  readCount: () => number
  writeCount: (value: number) => void
  onError: (error: unknown) => void
}

export function registerServiceWorker(deps: ServiceWorkerDeps): void {
  if (!deps.enabled) return

  // Read before registering. On a first visit, the first change is not an update.
  const hadController = deps.hasController()

  let reloading = false
  // Not 0, or the first check may be skipped.
  let lastUpdateCheck = Number.NEGATIVE_INFINITY
  let registration: RegistrationLike | null = null

  const claimReload = (): boolean => {
    try {
      const count = deps.readCount()
      if (count >= MAX_RELOADS_PER_SESSION) return false
      deps.writeCount(count + 1)
      return true
    } catch {
      // No storage means no guard, so never reload.
      return false
    }
  }

  deps.onControllerChange(() => {
    if (!hadController || reloading) return
    if (!claimReload()) return
    reloading = true
    // Reload, so the page and the new worker match. Nothing is lost; the app has no forms.
    deps.reload()
  })

  deps.onVisibilityChange(() => {
    if (!deps.isPageVisible() || registration === null) return
    const now = deps.now()
    if (now - lastUpdateCheck < UPDATE_THROTTLE_MS) return
    lastUpdateCheck = now
    Promise.resolve(registration.update()).catch(deps.onError)
  })

  deps.register()
    .then((value) => {
      registration = value
    })
    .catch(deps.onError)
}

/** With the browser's own objects. */
export function createBrowserDeps(enabled: boolean): ServiceWorkerDeps {
  return {
    enabled: enabled && 'serviceWorker' in navigator,
    // Never check through the HTTP cache.
    register: () => navigator.serviceWorker.register('/service-worker.js', { updateViaCache: 'none' }),
    hasController: () => Boolean(navigator.serviceWorker.controller),
    onControllerChange: handler =>
      navigator.serviceWorker.addEventListener('controllerchange', handler),
    onVisibilityChange: handler => document.addEventListener('visibilitychange', handler),
    isPageVisible: () => document.visibilityState === 'visible',
    reload: () => { window.location.reload() },
    now: () => Date.now(),
    readCount: () => Number(window.sessionStorage.getItem(RECOVERY_STORAGE_KEY) || 0),
    writeCount: (value) => { window.sessionStorage.setItem(RECOVERY_STORAGE_KEY, String(value)) },
    onError: (error) => { console.error('Service Worker registration failed:', error) }
  }
}
