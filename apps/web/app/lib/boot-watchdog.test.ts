import { describe, expect, it } from 'vitest'
import {
  BOOT_FALLBACK_COPY,
  BOOT_RECOVERY_STORAGE_KEY,
  BOOT_TIMEOUT_MS,
  BOOT_WATCHDOG_SOURCE,
  RECOVERABLE_CACHES,
  STALE_SHELL_MESSAGE
} from './boot-watchdog'
import { RECOVERY_STORAGE_KEY } from './register-service-worker'

/** The updater's own count, apart from the watchdog's. */
const SW_UPDATE_RELOADS_SPENT = 1

// An inline script, so run its text against a fake window.

interface FakeElement {
  id: string
  hidden: boolean
  textContent: string
  attributes: Record<string, string>
  listeners: Record<string, (() => void)[]>
  setAttribute: (name: string, value: string) => void
  addEventListener: (type: string, handler: () => void) => void
  click: () => void
}

function createElement(id: string): FakeElement {
  const element: FakeElement = {
    id,
    hidden: true,
    textContent: '',
    attributes: {},
    listeners: {},
    setAttribute(name, value) {
      element.attributes[name] = value
    },
    addEventListener(type, handler) {
      element.listeners[type] = element.listeners[type] || []
      element.listeners[type].push(handler)
    },
    click() {
      for (const handler of element.listeners.click || []) handler()
    }
  }
  return element
}

function setup(options: {
  onLine?: boolean
  storage?: 'ok' | 'throws'
  /** The watchdog's own count. */
  stored?: string
  /** The updater's count. */
  swStored?: string
  /** Fails while <head> is still parsing. */
  bodyParsed?: boolean
} = {}) {
  const elements = new Map<string, FakeElement>([
    ['boot-fallback', createElement('boot-fallback')],
    ['boot-fallback-message', createElement('boot-fallback-message')],
    ['boot-fallback-retry', createElement('boot-fallback-retry')]
  ])
  const splash = createElement('splash')
  let bodyParsed = options.bodyParsed ?? true
  const documentListeners: Record<string, (() => void)[]> = {}

  const windowListeners: Record<string, ((event: unknown) => void)[]> = {}
  const swListeners: Record<string, ((event: unknown) => void)[]> = {}
  const timers = new Map<number, { fn: () => void, ms: number }>()
  const deletedCaches: string[] = []
  let nextTimerId = 1
  let reloads = 0
  let unregisters = 0
  const store = new Map<string, string>()
  // Only the watchdog's. Use `swStored` for the updater's.
  if (options.stored !== undefined) store.set(BOOT_RECOVERY_STORAGE_KEY, options.stored)
  if (options.swStored !== undefined) store.set(RECOVERY_STORAGE_KEY, options.swStored)

  const throwingStorage = {
    getItem: () => { throw new Error('storage disabled') },
    setItem: () => { throw new Error('storage disabled') },
    removeItem: () => { throw new Error('storage disabled') }
  }

  const w = {
    Promise,
    document: {
      getElementById: (id: string) => (bodyParsed ? elements.get(id) ?? null : null),
      querySelector: (selector: string) =>
        (bodyParsed && selector === '[data-boot-splash]' ? splash : null),
      addEventListener(type: string, handler: () => void) {
        documentListeners[type] = documentListeners[type] || []
        documentListeners[type].push(handler)
      }
    },
    navigator: {
      onLine: options.onLine ?? true,
      serviceWorker: {
        addEventListener(type: string, handler: (event: unknown) => void) {
          swListeners[type] = swListeners[type] || []
          swListeners[type].push(handler)
        },
        getRegistrations: async () => [{
          unregister: async () => {
            unregisters++
            return true
          }
        }]
      }
    },
    caches: {
      delete: async (name: string) => {
        deletedCaches.push(name)
        return true
      }
    },
    sessionStorage: options.storage === 'throws'
      ? throwingStorage
      : {
          getItem: (key: string) => store.get(key) ?? null,
          setItem: (key: string, value: string) => { store.set(key, value) },
          removeItem: (key: string) => { store.delete(key) }
        },
    location: { reload: () => { reloads++ } },
    addEventListener(type: string, handler: (event: unknown) => void) {
      windowListeners[type] = windowListeners[type] || []
      windowListeners[type].push(handler)
    },
    setTimeout(fn: () => void, ms: number) {
      const id = nextTimerId++
      timers.set(id, { fn, ms })
      return id
    },
    clearTimeout(id: number) {
      timers.delete(id)
    },
    __commuteBoot: undefined as { ok: () => void, retry: () => void } | undefined
  }

  new Function('window', BOOT_WATCHDOG_SOURCE)(w)

  const fire = (type: string, event: unknown) => {
    for (const handler of windowListeners[type] || []) handler(event)
  }

  return {
    boot: () => w.__commuteBoot!,
    panel: elements.get('boot-fallback')!,
    message: elements.get('boot-fallback-message')!,
    retryButton: elements.get('boot-fallback-retry')!,
    splash,
    deletedCaches,
    reloads: () => reloads,
    unregisters: () => unregisters,
    stored: () => store.get(BOOT_RECOVERY_STORAGE_KEY),
    swStored: () => store.get(RECOVERY_STORAGE_KEY),
    fireBootTimeout: () => {
      const due = [...timers.entries()].filter(([, t]) => t.ms === BOOT_TIMEOUT_MS)
      for (const [id, timer] of due) {
        timers.delete(id)
        timer.fn()
      }
    },
    fireScriptError: (src: string, tagName = 'SCRIPT') =>
      fire('error', { target: { tagName, src } }),
    fireRejection: () => fire('unhandledrejection', {}),
    fireStaleShellMessage: () => {
      for (const handler of swListeners.message || []) {
        handler({ data: { type: STALE_SHELL_MESSAGE } })
      }
    },
    parseBody: () => {
      bodyParsed = true
      for (const handler of documentListeners.DOMContentLoaded || []) handler()
    },
    // Wait for every promise.
    settle: () => new Promise(resolve => globalThis.setTimeout(resolve, 0))
  }
}

describe('boot watchdog', () => {
  it('stands down once hydration reports success', async () => {
    const harness = setup({ stored: '1' })
    harness.boot().ok()
    harness.fireBootTimeout()
    await harness.settle()

    expect(harness.reloads()).toBe(0)
    expect(harness.panel.hidden).toBe(true)
    // A good start resets it.
    expect(harness.stored()).toBeUndefined()
  })

  it('ignores a rejection that arrives after hydration', async () => {
    const harness = setup()
    harness.boot().ok()
    harness.fireRejection()
    await harness.settle()

    expect(harness.reloads()).toBe(0)
    expect(harness.panel.hidden).toBe(true)
  })

  // Never reload on a timeout alone, or a slow connection loops.
  it('shows the retry UI without reloading when only the timeout fires', async () => {
    const harness = setup()
    harness.fireBootTimeout()
    await harness.settle()

    expect(harness.reloads()).toBe(0)
    expect(harness.panel.hidden).toBe(false)
    expect(harness.message.textContent).toBe(BOOT_FALLBACK_COPY.slow)
    expect(harness.splash.attributes['aria-busy']).toBe('false')
  })

  it('recovers once on an unhandled module rejection', async () => {
    const harness = setup()
    harness.fireRejection()
    await harness.settle()

    expect(harness.reloads()).toBe(1)
    expect(harness.unregisters()).toBe(1)
    expect(harness.deletedCaches).toEqual(RECOVERABLE_CACHES)
  })

  // Never clear the tiles.
  it('never clears the map tile cache', async () => {
    const harness = setup()
    harness.fireRejection()
    await harness.settle()

    // By prefix, since the name changes with the tiles.
    expect(harness.deletedCaches.some(name => name.startsWith('pwa-cache'))).toBe(false)
  })

  it('recovers on a failed asset script element', async () => {
    const harness = setup()
    harness.fireScriptError('/assets/entry.client-ABC123.js')
    await harness.settle()

    expect(harness.reloads()).toBe(1)
  })

  it('recovers on a failed asset stylesheet', async () => {
    const harness = setup()
    harness.fireScriptError('/assets/root-ABC123.css', 'LINK')
    await harness.settle()

    expect(harness.reloads()).toBe(1)
  })

  it('ignores a broken image outside /assets/', async () => {
    const harness = setup()
    harness.fireScriptError('/img/og-image.png', 'IMG')
    await harness.settle()

    expect(harness.reloads()).toBe(0)
    expect(harness.panel.hidden).toBe(true)
  })

  it('recovers when the service worker reports a stale shell', async () => {
    const harness = setup()
    harness.fireStaleShellMessage()
    await harness.settle()

    expect(harness.reloads()).toBe(1)
  })

  it('reloads only once when several signals arrive together', async () => {
    const harness = setup()
    harness.fireRejection()
    harness.fireScriptError('/assets/entry.client-ABC123.js')
    harness.fireStaleShellMessage()
    await harness.settle()

    expect(harness.reloads()).toBe(1)
  })

  it('shows the retry UI instead of reloading when the budget is spent', async () => {
    const harness = setup({ stored: '1' })
    harness.fireRejection()
    await harness.settle()

    expect(harness.reloads()).toBe(0)
    expect(harness.message.textContent).toBe(BOOT_FALLBACK_COPY.failed)
  })

  // The updater's reload must not use up the watchdog's.
  it('still recovers after a worker-update reload has already happened', async () => {
    const harness = setup({ swStored: String(SW_UPDATE_RELOADS_SPENT) })
    harness.fireStaleShellMessage()
    await harness.settle()

    expect(harness.reloads()).toBe(1)
  })

  it('does not reload when sessionStorage is unavailable', async () => {
    const harness = setup({ storage: 'throws' })
    harness.fireRejection()
    await harness.settle()

    expect(harness.reloads()).toBe(0)
    expect(harness.message.textContent).toBe(BOOT_FALLBACK_COPY.failed)
  })

  it('tells an offline user to reconnect rather than reloading', async () => {
    const harness = setup({ onLine: false })
    harness.fireRejection()
    await harness.settle()

    expect(harness.reloads()).toBe(0)
    expect(harness.message.textContent).toBe(BOOT_FALLBACK_COPY.offline)
  })

  // It can fail before <body> exists.
  it('still reveals the retry UI when the failure precedes the body', async () => {
    const harness = setup({ bodyParsed: false, stored: '1' })
    harness.fireRejection()
    await harness.settle()
    expect(harness.panel.hidden).toBe(true)

    harness.parseBody()

    expect(harness.panel.hidden).toBe(false)
    expect(harness.message.textContent).toBe(BOOT_FALLBACK_COPY.failed)
    expect(harness.splash.attributes['aria-busy']).toBe('false')
  })

  it('wires the retry button even on the deferred path', async () => {
    const harness = setup({ bodyParsed: false, stored: '1' })
    harness.fireRejection()
    await harness.settle()
    harness.parseBody()

    harness.retryButton.click()
    await harness.settle()

    expect(harness.reloads()).toBe(1)
  })

  it('reloads on a retry tap even after the budget is spent', async () => {
    const harness = setup({ stored: '1' })
    harness.fireRejection()
    await harness.settle()
    expect(harness.reloads()).toBe(0)

    harness.retryButton.click()
    await harness.settle()

    expect(harness.reloads()).toBe(1)
    expect(harness.stored()).toBeUndefined()
  })
})
