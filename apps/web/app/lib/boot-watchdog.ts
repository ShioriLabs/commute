/**
 * Recovers once when hydration never happens, usually from a stale shell. Must be an inline classic
 * script, since a failed import stops the bundle before it runs. A string that reads only `w`, so
 * tests can fake the window.
 */

/** Separate from register-service-worker.ts's budget, or one reload blocks the other. */
export const BOOT_RECOVERY_STORAGE_KEY = 'commute:boot-watchdog-recovery'

/** Caches to clear. Never add the tile cache; it is 8.6 MiB. */
export const RECOVERABLE_CACHES = ['commute-shell-v1', 'commute-assets-v1']

/** Only shows the retry screen. Never reload on a timeout. */
export const BOOT_TIMEOUT_MS = 10_000

/** So a stuck CacheStorage can't trap the user. */
export const RECOVERY_DEADLINE_MS = 1500

export const STALE_SHELL_MESSAGE = 'commute:stale-shell'

export const BOOT_FALLBACK_ID = 'boot-fallback'
export const BOOT_FALLBACK_MESSAGE_ID = 'boot-fallback-message'
export const BOOT_FALLBACK_RETRY_ID = 'boot-fallback-retry'

/** In the app's Indonesian. */
export const BOOT_FALLBACK_COPY = {
  slow: 'Lama banget ya? Coba muat ulang',
  offline: 'Kamu lagi offline dan datanya belum tersimpan. Sambungin internet dulu, ya',
  failed: 'Gagal memuat aplikasi. Coba muat ulang'
}

export const BOOT_WATCHDOG_SOURCE = `
;(function (w) {
  var hydrated = false
  var recovered = false
  var timer = null

  var RECOVERABLE = ${JSON.stringify(RECOVERABLE_CACHES)}
  var COPY = ${JSON.stringify(BOOT_FALLBACK_COPY)}
  var STORAGE_KEY = ${JSON.stringify(BOOT_RECOVERY_STORAGE_KEY)}

  function readCount() {
    return Number(w.sessionStorage.getItem(STORAGE_KEY) || 0)
  }

  // False when no reload is allowed. Without storage, never reload, or it could loop.
  function claimAttempt() {
    try {
      if (readCount() >= 1) return false
      w.sessionStorage.setItem(STORAGE_KEY, '1')
      return true
    } catch (err) {
      return false
    }
  }

  function clearGuard() {
    try {
      w.sessionStorage.removeItem(STORAGE_KEY)
    } catch (err) { /* nothing to clear */ }
  }

  function revealRetryUi(reason) {
    var panel = w.document.getElementById(${JSON.stringify(BOOT_FALLBACK_ID)})
    var message = w.document.getElementById(${JSON.stringify(BOOT_FALLBACK_MESSAGE_ID)})
    if (message) message.textContent = COPY[reason] || COPY.failed
    if (panel) panel.hidden = false
    var splash = w.document.querySelector('[data-boot-splash]')
    if (splash) splash.setAttribute('aria-busy', 'false')
    // Here, since the button doesn't exist yet in <head>.
    var retry = w.document.getElementById(${JSON.stringify(BOOT_FALLBACK_RETRY_ID)})
    if (retry) {
      retry.addEventListener('click', function () {
        w.__commuteBoot.retry()
      })
    }
  }

  // It can fail before <body> exists, so wait for the panel.
  function showRetryUi(reason) {
    if (w.document.getElementById(${JSON.stringify(BOOT_FALLBACK_ID)})) {
      return revealRetryUi(reason)
    }
    w.document.addEventListener('DOMContentLoaded', function () {
      revealRetryUi(reason)
    })
  }

  function withDeadline(promises) {
    return new w.Promise(function (resolve) {
      var done = false
      function finish() {
        if (done) return
        done = true
        resolve()
      }
      w.setTimeout(finish, ${RECOVERY_DEADLINE_MS})
      w.Promise.all(promises).then(finish, finish)
    })
  }

  function purge() {
    var jobs = []
    try {
      if (w.caches) {
        for (var i = 0; i < RECOVERABLE.length; i++) jobs.push(w.caches.delete(RECOVERABLE[i]))
      }
    } catch (err) { /* no caches; the reload may be enough */ }
    try {
      if (w.navigator.serviceWorker) {
        jobs.push(w.navigator.serviceWorker.getRegistrations().then(function (regs) {
          return w.Promise.all(regs.map(function (reg) { return reg.unregister() }))
        }))
      }
    } catch (err) { /* nothing registered */ }
    return withDeadline(jobs)
  }

  // Reload only on proof of a failure. A timeout alone just shows the button.
  function fail(hasEvidence) {
    if (hydrated || recovered) return
    recovered = true
    if (timer !== null) w.clearTimeout(timer)

    if (!hasEvidence) return showRetryUi('slow')
    if (!w.navigator.onLine) return showRetryUi('offline')
    if (!claimAttempt()) return showRetryUi('failed')

    purge().then(function () { w.location.reload() })
  }

  function isAssetElement(target) {
    if (!target || !target.tagName) return false
    var tag = target.tagName
    if (tag !== 'SCRIPT' && tag !== 'LINK') return false
    var href = target.src || target.href || ''
    return href.indexOf('/assets/') !== -1
  }

  w.addEventListener('error', function (event) {
    if (isAssetElement(event.target)) fail(true)
  }, true)

  w.addEventListener('unhandledrejection', function () {
    fail(true)
  })

  try {
    if (w.navigator.serviceWorker) {
      w.navigator.serviceWorker.addEventListener('message', function (event) {
        if (event && event.data && event.data.type === ${JSON.stringify(STALE_SHELL_MESSAGE)}) {
          fail(true)
        }
      })
    }
  } catch (err) { /* no service worker to hear from */ }

  timer = w.setTimeout(function () { fail(false) }, ${BOOT_TIMEOUT_MS})

  w.__commuteBoot = {
    ok: function () {
      hydrated = true
      if (timer !== null) w.clearTimeout(timer)
      // A good start resets the count.
      clearGuard()
    },
    retry: function () {
      // Always allowed; the user asked.
      clearGuard()
      purge().then(function () { w.location.reload() })
    }
  }
})(window)
`
