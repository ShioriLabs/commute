import { SITE_TITLE } from './build-mode'

/** The title the middleware served. Keep it until the API answers, or Google indexes the bare code. */
let served: { pathname: string, title: string } | null = null

/** Called by root.tsx as it loads; hydration wipes the title. */
export function keepServedTitle() {
  if (typeof document === 'undefined') return
  served = { pathname: window.location.pathname, title: document.title }
}

/** Else `fallback`, when it was for another page. */
export function servedTitleOr(pathname: string, fallback: string): string {
  return served && served.pathname === pathname && served.title && served.title !== SITE_TITLE
    ? served.title
    : fallback
}
