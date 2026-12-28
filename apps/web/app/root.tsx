import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useLocation
} from 'react-router'
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import type { Route } from './+types/root'
import './app.css'
import { backCommuteOnce } from 'utils/commute-places'
import fontLatin from './fonts/plus-jakarta-sans-latin.woff2?url'
import { InstallableProvider } from './contexts/installable'
import Wordmark from './components/wordmark'
import NotFound from './components/not-found'
import {
  BOOT_FALLBACK_COPY,
  BOOT_FALLBACK_ID,
  BOOT_FALLBACK_MESSAGE_ID,
  BOOT_FALLBACK_RETRY_ID,
  BOOT_WATCHDOG_SOURCE
} from './lib/boot-watchdog'
import { keepServedTitle } from './lib/boot-title'
import { canonicalPath } from './lib/canonical'
import { canonicalUrlFor } from './lib/exit-links'
import { createBrowserDeps, registerServiceWorker } from './lib/register-service-worker'
import { THEME_BOOT_SOURCE, THEME_BOOT_STYLE, applyTheme, watchTheme } from './lib/theme'
import { IS_LITE, OG_IMAGE_URL, SITE_DESCRIPTION, SITE_ORIGIN, SITE_TITLE } from './lib/build-mode'

keepServedTitle()
if (!IS_LITE) backCommuteOnce()

declare global {
  interface Window {
    __commuteBoot?: { ok: () => void, retry: () => void }
  }
}

/** The site's name for Google. Must be in the shell, since it is read from "/". */
const SITE_NAME_LD = JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  'name': SITE_TITLE,
  'alternateName': ['Commute, oleh Shiori Labs', 'commute.shiorilabs.id'],
  'url': `${SITE_ORIGIN}/`
})

/** Defaults, replaced by a route's meta(). Never write them as tags; those stay next to the route's own. */
export function meta() {
  return [
    { title: SITE_TITLE },
    { name: 'description', content: SITE_DESCRIPTION }
  ]
}

export const links: Route.LinksFunction = () => [
  // Connect while the JS loads. Keep `anonymous`, or fetch() opens its own connection.
  { rel: 'preconnect', href: new URL(import.meta.env.VITE_API_BASE_URL).origin, crossOrigin: 'anonymous' },
  { rel: 'preload', href: fontLatin, as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' },
  {
    rel: 'manifest',
    href: '/manifest.json'
  },
  {
    rel: 'icon',
    href: '/favicon.png'
  }
]

/** The splash is in Layout, so it survives hydration and can fade. */
type BootSplashPhase = 'visible' | 'leaving' | 'gone'

const BootSplashDismissContext = createContext<() => void>(() => {})

/** Call once real content shows, never from Layout; the route may still be loading. */
function useDismissBootSplash() {
  const dismiss = useContext(BootSplashDismissContext)

  useEffect(() => {
    // Two frames, so the content is painted.
    let raf2 = 0
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(dismiss)
    })

    return () => {
      cancelAnimationFrame(raf1)
      cancelAnimationFrame(raf2)
    }
  }, [dismiss])
}

/**
 * Again after the inline script: React can drop <html>'s attributes, and the bar's colour depends
 * on the page.
 */
function ThemeSync() {
  const { pathname } = useLocation()
  useLayoutEffect(applyTheme, [pathname])
  useEffect(watchTheme, [])
  return null
}

/** An effect, since every path shares one shell. Reuses the middleware's tag. */
function CanonicalLink() {
  const { pathname, search } = useLocation()
  const href = canonicalUrlFor(canonicalPath(pathname, search), IS_LITE)
  useEffect(() => {
    let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
    if (!href) {
      link?.remove()
      return
    }
    if (!link) {
      link = document.createElement('link')
      link.rel = 'canonical'
      document.head.append(link)
    }
    link.href = href
  }, [href])
  return null
}

export function Layout({ children }: { children: React.ReactNode }) {
  // Must match the prerendered HTML. Once gone, it never returns.
  const [splashPhase, setSplashPhase] = useState<BootSplashPhase>('visible')
  const splashRef = useRef<HTMLDivElement>(null)

  /** Never goes back to 'visible'. */
  const dismissSplash = useCallback(() => {
    setSplashPhase(phase => (phase === 'visible' ? 'leaving' : phase))
  }, [])

  useEffect(() => {
    // Keep first. It tells the watchdog that React is running.
    window.__commuteBoot?.ok()

    // Never register in lite. The host would answer with HTML.
    registerServiceWorker(createBrowserDeps(import.meta.env.PROD && !IS_LITE))
  }, [])

  useEffect(() => {
    if (splashPhase !== 'leaving') return

    const el = splashRef.current
    const finish = () => setSplashPhase('gone')
    /** Ignore transitions from children. */
    const handleTransitionEnd = (event: TransitionEvent) => {
      if (event.target === el && event.propertyName === 'opacity') finish()
    }

    el?.addEventListener('transitionend', handleTransitionEnd)
    // In case the transition never fires.
    const timer = setTimeout(finish, 400)

    return () => {
      el?.removeEventListener('transitionend', handleTransitionEnd)
      clearTimeout(timer)
    }
  }, [splashPhase])

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        {/* From app/lib/build-mode.ts, so lite has its own. */}
        <meta name="keywords" content="commute, jadwal kereta, kereta api, krl, jakarta, indonesia, lrt, mrt, commuter line, lrt jabodebek, mrt jakarta, lrt jakarta" />
        <meta property="og:title" content={SITE_TITLE} />
        <meta property="og:description" content={SITE_DESCRIPTION} />
        <meta property="og:image" content={OG_IMAGE_URL} />
        <meta name="twitter:title" content={SITE_TITLE} />
        <meta name="twitter:description" content={SITE_DESCRIPTION} />
        <meta name="twitter:image" content={OG_IMAGE_URL} />
        {!IS_LITE && <meta property="og:site_name" content={SITE_TITLE} />}
        <meta property="og:type" content="website" />
        <meta property="og:url" content={SITE_ORIGIN} />
        <meta name="twitter:card" content="summary_large_image" />
        {!IS_LITE && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: SITE_NAME_LD }} />}
        <style dangerouslySetInnerHTML={{ __html: THEME_BOOT_STYLE }} />
        {!IS_LITE && <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SOURCE }} />}
        <Meta />
        <Links />
        {/* A classic script, so a failed module can't stop it. Production only. */}
        {import.meta.env.PROD && (
          <script dangerouslySetInnerHTML={{ __html: BOOT_WATCHDOG_SOURCE }} />
        )}
      </head>
      <body className="bg-canvas text-slate-900">
        <ThemeSync />
        <CanonicalLink />
        <InstallableProvider>
          <BootSplashDismissContext.Provider value={dismissSplash}>
            {children}
            {/* In the shell, so it shows before any JS. Above the map's overlay, below the retry panel. Never takes clicks. */}
            {splashPhase !== 'gone' && (
              <div
                ref={splashRef}
                className={clsx(
                  'fixed inset-0 z-boot-splash flex items-center justify-center bg-canvas pointer-events-none',
                  splashPhase === 'leaving' && 'boot-splash-leave'
                )}
                aria-live="assertive"
                aria-busy={splashPhase === 'visible'}
                data-boot-splash
              >
                <Wordmark className="w-56 max-w-[60vw] h-auto" />
                <span className="sr-only">Memuat...</span>
              </div>
            )}
            <ScrollRestoration />
            <Scripts />
          </BootSplashDismissContext.Provider>
        </InstallableProvider>
      </body>
    </html>
  )
}

export default function App() {
  useDismissBootSplash()

  return (
    <>
      <Outlet />
    </>
  )
}

/** Only the watchdog's retry panel. Kept here, since it is useless once React runs. */
export function HydrateFallback() {
  return (
    <>
      {/* Inline styles on purpose; the stylesheet may have failed. */}
      <div
        id={BOOT_FALLBACK_ID}
        hidden
        style={{
          position: 'fixed',
          inset: 0,
          // Above the splash. A number, since the token may not have loaded.
          zIndex: 50,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '16px',
          padding: '24px',
          background: 'var(--boot-ground, #fff8f8)',
          color: 'var(--boot-text, #0f172a)',
          textAlign: 'center',
          font: '600 16px/1.5 system-ui, sans-serif'
        }}
      >
        <p id={BOOT_FALLBACK_MESSAGE_ID} style={{ margin: 0, maxWidth: '28rem' }}>
          {BOOT_FALLBACK_COPY.failed}
        </p>
        <button
          type="button"
          id={BOOT_FALLBACK_RETRY_ID}
          style={{
            padding: '10px 20px',
            borderRadius: '9999px',
            border: 'none',
            background: '#f55875',
            color: '#ffffff',
            font: 'inherit',
            cursor: 'pointer'
          }}
        >
          Muat ulang
        </button>
      </div>
    </>
  )
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  // Or the splash covers the error forever.
  useDismissBootSplash()

  // A missing page is not a crash.
  if (isRouteErrorResponse(error) && error.status === 404) {
    return <NotFound />
  }

  let message = 'Oops!'
  let details = 'An unexpected error occurred'
  let stack: string | undefined

  if (isRouteErrorResponse(error)) {
    message = 'Error'
    details = error.statusText || details
  } else if (import.meta.env.DEV && error && error instanceof Error) {
    details = error.message
    stack = error.stack
  }

  return (
    <main className="pt-16 p-4 container mx-auto">
      <h1>{message}</h1>
      <p>{details}</p>
      {stack && (
        <pre className="w-full p-4 overflow-x-auto">
          <code>{stack}</code>
        </pre>
      )}
    </main>
  )
}
