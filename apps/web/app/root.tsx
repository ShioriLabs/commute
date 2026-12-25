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
import { createBrowserDeps, registerServiceWorker } from './lib/register-service-worker'
import { THEME_BOOT_SOURCE, THEME_BOOT_STYLE, applyTheme, watchTheme } from './lib/theme'
import { IS_LITE, OG_IMAGE_URL, SITE_DESCRIPTION, SITE_ORIGIN, SITE_TITLE } from './lib/build-mode'

keepServedTitle()

declare global {
  interface Window {
    __commuteBoot?: { ok: () => void, retry: () => void }
  }
}

// The name Google shows above our results, else it uses the parent domain. Read
// from "/" only, which the crawler middleware never sees, so it's in the shell.
const SITE_NAME_LD = JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  'name': SITE_TITLE,
  'alternateName': ['Commute, oleh Shiori Labs', 'commute.shiorilabs.id'],
  'url': `${SITE_ORIGIN}/`
})

/*
 * Shell defaults. Title and description live here, not as static tags in
 * <head>: a route's meta() replaces this one, while a static tag stayed in the
 * page next to it. Every page then carried "Aplikasi Jadwal Kereta…" as its
 * first description and a stray second <title>, and Google, which indexes the
 * rendered page, quoted UI text as the snippet instead. The prerendered shell
 * still gets exactly one of each, which the crawler middleware rewrites.
 */
export function meta() {
  return [
    { title: SITE_TITLE },
    { name: 'description', content: SITE_DESCRIPTION }
  ]
}

export const links: Route.LinksFunction = () => [
  { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
  {
    rel: 'preconnect',
    href: 'https://fonts.gstatic.com',
    crossOrigin: 'anonymous'
  },
  {
    rel: 'stylesheet',
    href: 'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400..800&display=swap'
  },
  {
    rel: 'manifest',
    href: '/manifest.json'
  },
  {
    rel: 'icon',
    href: '/favicon.png'
  }
]

// The boot splash lives in Layout rather than HydrateFallback so it survives
// hydration: Layout persists when the router swaps the fallback for real route
// content, which is what lets the splash fade out over the mounting app
// instead of disappearing in a single frame on unmount.
type BootSplashPhase = 'visible' | 'leaving' | 'gone'

const BootSplashDismissContext = createContext<() => void>(() => {})

// Called from the components that mount when real content is on screen — App
// (route tree committed) and ErrorBoundary (first render threw). Not from
// Layout's own effect: that fires at hydration, when the route module may
// still be a lazy chunk in flight and the splash is the only thing worth
// showing.
function useDismissBootSplash() {
  const dismiss = useContext(BootSplashDismissContext)

  useEffect(() => {
    // Double rAF: the content underneath has not just committed but painted,
    // so the fade reveals real pixels rather than racing first paint.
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

// The inline script did this before the first paint. Again here because React
// drops <html>'s attributes when it falls back to a client render, and because
// the browser chrome's colour depends on the page.
function ThemeSync() {
  const { pathname } = useLocation()
  useLayoutEffect(applyTheme, [pathname])
  useEffect(watchTheme, [])
  return null
}

// An effect, not a tag in <head>: the shell is prerendered once for every path, and would claim to be the home page.
// Reuses the crawler middleware's tag, so there is only ever one.
function CanonicalLink() {
  const { pathname, search } = useLocation()
  const href = `${SITE_ORIGIN}${canonicalPath(pathname, search)}`
  useEffect(() => {
    let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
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
  // 'visible' initially so the first client render matches the prerendered
  // markup; the fade is only ever triggered from effects. Layout is never
  // unmounted, so once dismissed the splash stays gone for the life of the
  // page — client-side navigation cannot re-show it.
  const [splashPhase, setSplashPhase] = useState<BootSplashPhase>('visible')
  const splashRef = useRef<HTMLDivElement>(null)

  // Functional update makes dismissal one-shot: 'leaving'/'gone' never regress
  // to 'visible', however many mounted routes call dismiss.
  const dismissSplash = useCallback(() => {
    setSplashPhase(phase => (phase === 'visible' ? 'leaving' : phase))
  }, [])

  useEffect(() => {
    // First statement, before anything that could throw: this effect running at
    // all proves React hydrated, which is the only signal that tells the boot
    // watchdog to stand down.
    window.__commuteBoot?.ok()

    // The lite bundle ships without a service worker, and skipping registration
    // is the load-bearing half of that — deleting the file alone is not enough.
    // A registration attempt would request /service-worker.js, the host's SPA
    // fallback would answer with index.html, and the browser would be handed
    // HTML as a worker script. That is the same shape as the cached-shell-under-
    // a-JS-URL incident, arriving by a different route.
    registerServiceWorker(createBrowserDeps(import.meta.env.PROD && !IS_LITE))
  }, [])

  useEffect(() => {
    if (splashPhase !== 'leaving') return

    const el = splashRef.current
    const finish = () => setSplashPhase('gone')
    // Guard on target and property: the wordmark's letter animations don't
    // emit transitionend, but any future child transition would bubble here.
    const handleTransitionEnd = (event: TransitionEvent) => {
      if (event.target === el && event.propertyName === 'opacity') finish()
    }

    el?.addEventListener('transitionend', handleTransitionEnd)
    // Fallback for when the transition never fires (hidden tab, transition
    // skipped): the splash must still leave the DOM.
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
        {/* Site identity comes from app/lib/build-mode.ts so the lite bundle can
            carry its own origin and title. The constants fold at build time, so
            the production shell prerenders these exactly as it always has. */}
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
        {/*
          Classic (non-module) script, so it executes synchronously and cannot
          itself be a victim of the module-loading failure it exists to catch.
          Prerendered into the static shell by the same mechanism as
          HydrateFallback, and PROD-only to match the service worker.
        */}
        {import.meta.env.PROD && (
          <script dangerouslySetInnerHTML={{ __html: BOOT_WATCHDOG_SOURCE }} />
        )}
      </head>
      <body className="bg-canvas text-slate-900">
        <ThemeSync />
        {!IS_LITE && <CanonicalLink />}
        <InstallableProvider>
          <BootSplashDismissContext.Provider value={dismissSplash}>
            {children}
            {/*
              Prerendered into the static shell (Layout renders it
              unconditionally at build time), so it paints before any JS
              arrives. z-boot-splash keeps it above everything that can exist during
              boot — including the map morph overlay, so a direct /map
              entry crossfades the wordmark out over the skeleton already
              drawing underneath instead of the overlay hard-cutting over the
              splash — and below the boot-fallback retry panel.
              Permanently click-through: pre-hydration nothing beneath it is
              interactive, and the watchdog's panel is a separate element.
            */}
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

// SPA mode (ssr: false) prerenders only this root route into index.html. The
// visible boot splash lives in Layout (so it can persist past hydration and
// fade out); what remains here is the watchdog's retry panel, kept in the
// fallback on purpose: it is only reachable when hydration never happens — the
// watchdog latches once React hydrates — so parking it in Layout would carry a
// dead hidden panel and its retry wiring in the live app forever.
export function HydrateFallback() {
  return (
    <>
      {/*
        Revealed by the boot watchdog when the bundle never arrives. Styled with
        inline styles rather than Tailwind classes on purpose: one of the
        failures this handles is /assets/root-*.css coming back as the SPA
        fallback's HTML, in which case every utility class is a no-op and a
        class-styled panel would be invisible exactly when it is needed. This is
        the one place in the app where inline styles are the correct call.
      */}
      <div
        id={BOOT_FALLBACK_ID}
        hidden
        style={{
          position: 'fixed',
          inset: 0,
          // Above the boot splash (--z-index-boot-splash), which is still mounted
          // and 'visible' whenever the watchdog reveals this panel. A literal
          // rather than the token: this panel is the last resort when boot has
          // gone wrong, and that is exactly the case where the stylesheet
          // carrying the token may be the thing that failed to load.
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
  // Without this a first-render crash would leave the splash covering the
  // error screen forever: ErrorBoundary replaces App, so App's dismiss never
  // runs.
  useDismissBootSplash()

  // A missing page isn't a crash — it gets the app's own screen rather than the
  // bare stack-dump treatment below, which is for genuine failures.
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
