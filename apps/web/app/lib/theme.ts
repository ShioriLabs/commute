import { useSyncExternalStore } from 'react'
import { IS_LITE } from './build-mode'

export const THEME_MODES = ['system', 'light', 'dark', 'black'] as const
export type ThemeMode = typeof THEME_MODES[number]
/** With the system setting applied. */
export type ThemeLook = Exclude<ThemeMode, 'system'>

export const THEME_STORAGE_KEY = 'commute:theme'
/** For someone who never picked. */
export const UNSET_MODE: ThemeMode = 'system'

const DARK_QUERY = '(prefers-color-scheme: dark)'

/** Needed before the stylesheet. Must match app.css; theme.test.ts checks. */
export const LOOK_COLORS: Record<ThemeLook, { canvas: string, ground: string, text: string }> = {
  light: { canvas: '#FFF8F8', ground: '#FFFFFF', text: '#0F172A' },
  dark: { canvas: '#0C1B2A', ground: '#08141F', text: '#F1F5F9' },
  black: { canvas: '#000000', ground: '#000000', text: '#F1F5F9' }
}

/** Inlined in <head>, for the first paint. */
export const THEME_BOOT_STYLE = (Object.keys(LOOK_COLORS) as ThemeLook[]).map((look) => {
  const { canvas, text } = LOOK_COLORS[look]
  const selector = look === 'light' ? 'html' : `html[data-theme="${look}"]`
  return `${selector}{--boot-ground:${canvas};--boot-text:${text};background:${canvas};color-scheme:${look === 'light' ? 'light' : 'dark'}}`
}).join('')

/** Inlined in <head>, before the stylesheets. Reads only `w`, for tests. */
export const THEME_BOOT_SOURCE = `
;(function (w) {
  var mode = ${JSON.stringify(UNSET_MODE)}
  try {
    var stored = w.localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)})
    if (stored !== null) mode = ${JSON.stringify(THEME_MODES)}.indexOf(stored) < 0 ? 'system' : stored
  } catch (err) { /* storage blocked: the default */ }
  var look = mode
  if (mode === 'system') look = w.matchMedia && w.matchMedia(${JSON.stringify(DARK_QUERY)}).matches ? 'dark' : 'light'
  w.document.documentElement.setAttribute('data-theme', look)
  var tag = w.document.createElement('meta')
  tag.setAttribute('name', 'theme-color')
  var colors = ${JSON.stringify(LOOK_COLORS)}[look]
  tag.setAttribute('content', /^\\/(map\\/?)?$/.test(w.location.pathname) ? colors.canvas : colors.ground)
  w.document.head.appendChild(tag)
})(window)
`

export function parseThemeMode(stored: string | null): ThemeMode {
  if (stored === null) return UNSET_MODE
  return (THEME_MODES as readonly string[]).includes(stored) ? stored as ThemeMode : 'system'
}

/** System never means black. */
export function resolveTheme(mode: ThemeMode, systemDark: boolean): ThemeLook {
  if (mode !== 'system') return mode
  return systemDark ? 'dark' : 'light'
}

/** The browser bar's colour: the canvas on home and the map, the ground elsewhere. */
export function themeColor(look: ThemeLook, pathname: string): string {
  return /^\/(map\/?)?$/.test(pathname) ? LOOK_COLORS[look].canvas : LOOK_COLORS[look].ground
}

/** The pick, when storage is blocked. */
let picked: ThemeMode | null = null
const listeners = new Set<() => void>()

function getMode(): ThemeMode {
  // Lite has no settings page.
  if (IS_LITE) return 'light'
  if (picked) return picked
  try {
    return parseThemeMode(window.localStorage.getItem(THEME_STORAGE_KEY))
  } catch {
    return UNSET_MODE
  }
}

/** Set the theme on <html> and theme-color. Safe to call any time. */
export function applyTheme() {
  const root = document.documentElement
  const look = resolveTheme(getMode(), window.matchMedia(DARK_QUERY).matches)
  if (root.dataset.theme !== look) {
    // Or every element fades by itself.
    root.setAttribute('data-theme-switching', '')
    root.dataset.theme = look
    requestAnimationFrame(() => requestAnimationFrame(() => root.removeAttribute('data-theme-switching')))
  }
  // Never in JSX, or React adds a second tag.
  let tag = document.querySelector('meta[name="theme-color"]')
  if (!tag) {
    tag = document.createElement('meta')
    tag.setAttribute('name', 'theme-color')
    document.head.appendChild(tag)
  }
  tag.setAttribute('content', themeColor(look, window.location.pathname))
}

export function setThemeMode(mode: ThemeMode) {
  picked = mode
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode)
    picked = null
  } catch { /* kept in `picked` */ }
  applyTheme()
  listeners.forEach(listener => listener())
}

/** Follow the system and other tabs. Returns the cleanup. */
export function watchTheme(): () => void {
  const media = window.matchMedia(DARK_QUERY)
  const onStorage = (event: StorageEvent) => {
    // Null means storage was cleared.
    if (event.key !== null && event.key !== THEME_STORAGE_KEY) return
    applyTheme()
    listeners.forEach(listener => listener())
  }
  media.addEventListener('change', applyTheme)
  window.addEventListener('storage', onStorage)
  return () => {
    media.removeEventListener('change', applyTheme)
    window.removeEventListener('storage', onStorage)
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useThemeMode(): ThemeMode {
  return useSyncExternalStore(subscribe, getMode, () => UNSET_MODE)
}
