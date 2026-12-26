/** Where a link goes. Lite links to the full app for anything but the map and fare pages. */
import { FULL_APP_ORIGIN, IS_LITE } from './build-mode'

/** Pages lite serves. Listed by hand, since every route is registered there too. */
const LITE_SURFACES = ['/map', '/fare']

/** `/` counts; it is the map in lite. */
export function isLiteSurface(path: string): boolean {
  // Compare the path only.
  const pathname = path.split('?')[0].split('#')[0]
  if (pathname === '/') return true
  return LITE_SURFACES.some(surface => pathname === surface || pathname.startsWith(`${surface}/`))
}

export type ExitTarget =
  | { kind: 'internal', to: string }
  | { kind: 'external', href: string }

/** Takes the flag, for tests. */
export function resolveExitFor(to: string, isLite: boolean): ExitTarget {
  if (!isLite) return { kind: 'internal', to }
  if (isLiteSurface(to)) return { kind: 'internal', to }
  return { kind: 'external', href: new URL(to, FULL_APP_ORIGIN).href }
}

/** The canonical URL, or null. Lite points to the full app for all but its own pages. */
export function canonicalUrlFor(path: string, isLite: boolean): string | null {
  return isLite && isLiteSurface(path) ? null : `${FULL_APP_ORIGIN}${path}`
}

/** For the current build. */
export function resolveExit(to: string): ExitTarget {
  return resolveExitFor(to, IS_LITE)
}

/** The way out of the map. Never use `resolveExit('/')`; in lite that is the map. */
export const HOME_EXIT: ExitTarget = IS_LITE
  ? { kind: 'external', href: FULL_APP_ORIGIN }
  : { kind: 'internal', to: '/' }
