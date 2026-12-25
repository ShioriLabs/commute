import { SITE_TITLE } from './build-mode'

/*
 * The title the page was served with. For crawlers functions/_middleware.ts has
 * already put the real one there; hydration then replaced it with the station's
 * code until the API answered, and "Jadwal Lengkap KRL TKO" got indexed when it
 * didn't.
 */
let served: { pathname: string, title: string } | null = null

/** Called by root.tsx as it loads: the routes load after hydration, when the title is already gone. */
export function keepServedTitle() {
  if (typeof document === 'undefined') return
  served = { pathname: window.location.pathname, title: document.title }
}

/** The served title when it was written for this page, else `fallback`. */
export function servedTitleOr(pathname: string, fallback: string): string {
  return served && served.pathname === pathname && served.title && served.title !== SITE_TITLE
    ? served.title
    : fallback
}
