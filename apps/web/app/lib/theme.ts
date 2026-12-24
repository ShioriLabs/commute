import { useSyncExternalStore } from 'react'
import { IS_LITE } from './build-mode'

export const THEME_MODES = ['system', 'light', 'dark', 'black'] as const
export type ThemeMode = typeof THEME_MODES[number]
/** What the page wears once the system setting has been looked at. */
export type ThemeLook = Exclude<ThemeMode, 'system'>

export const THEME_STORAGE_KEY = 'commute:theme'
/** 'true' lets the FDTJ map go dark with the theme. An experiment, off until picked. */
export const DARK_MAP_STORAGE_KEY = 'commute:dark-map'
// What someone who has never picked gets.
export const UNSET_MODE: ThemeMode = 'system'

// /map?dark=true, for showing the dark map to someone without walking them through settings.
const LINK_PATH = /^\/map\/?$/
const LINK_QUERY = /[?&]dark=true(?:&|$)/

const DARK_QUERY = '(prefers-color-scheme: dark)'

/** Page grounds needed before (or without) the stylesheet. The same values as app.css: theme.test.ts compares them. */
export const LOOK_COLORS: Record<ThemeLook, { canvas: string, ground: string, text: string }> = {
  light: { canvas: '#FFF8F8', ground: '#FFFFFF', text: '#0F172A' },
  dark: { canvas: '#0C1B2A', ground: '#08141F', text: '#F1F5F9' },
  black: { canvas: '#000000', ground: '#000000', text: '#F1F5F9' }
}

/** Inlined in <head>, so the first paint and the boot failure panel are right without app.css. */
export const THEME_BOOT_STYLE = (Object.keys(LOOK_COLORS) as ThemeLook[]).map((look) => {
  const { canvas, text } = LOOK_COLORS[look]
  const selector = look === 'light' ? 'html' : `html[data-theme="${look}"]`
  return `${selector}{--boot-ground:${canvas};--boot-text:${text};background:${canvas};color-scheme:${look === 'light' ? 'light' : 'dark'}}`
}).join('')

/** Inlined in <head> ahead of the stylesheets. Reads everything off `w`, so theme.test.ts can run it on a fake window. */
export const THEME_BOOT_SOURCE = `
;(function (w) {
  var mode = ${JSON.stringify(UNSET_MODE)}
  try {
    var stored = w.localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)})
    if (stored !== null) mode = ${JSON.stringify(THEME_MODES)}.indexOf(stored) < 0 ? 'system' : stored
  } catch (err) { /* storage blocked: the default */ }
  var look = mode
  if (mode === 'system') look = w.matchMedia && w.matchMedia(${JSON.stringify(DARK_QUERY)}).matches ? 'dark' : 'light'
  var linked = ${LINK_PATH}.test(w.location.pathname) && ${LINK_QUERY}.test(w.location.search)
  if (linked && look === 'light') look = 'dark'
  w.document.documentElement.setAttribute('data-theme', look)
  try {
    if (look !== 'light' && (linked || w.localStorage.getItem(${JSON.stringify(DARK_MAP_STORAGE_KEY)}) === 'true')) w.document.documentElement.setAttribute('data-map-look', look)
  } catch (err) { /* storage blocked: the map as drawn */ }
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

/** System never comes to black: that one is only ever picked. */
export function resolveTheme(mode: ThemeMode, systemDark: boolean): ThemeLook {
  if (mode !== 'system') return mode
  return systemDark ? 'dark' : 'light'
}

/** The browser chrome's colour: home and the map sit on the canvas, every other page on the ground. */
export function themeColor(look: ThemeLook, pathname: string): string {
  return /^\/(map\/?)?$/.test(pathname) ? LOOK_COLORS[look].canvas : LOOK_COLORS[look].ground
}

// Holds the pick for this page's life when storage is blocked.
let picked: ThemeMode | null = null
let pickedDarkMap: boolean | null = null
// Whether this visit began at the link. Held until reload or a pick in settings, and never stored.
let linked: boolean | null = null
const listeners = new Set<() => void>()

function getMode(): ThemeMode {
  // The lite build has no settings page to switch back on.
  if (IS_LITE) return 'light'
  if (picked) return picked
  try {
    return parseThemeMode(window.localStorage.getItem(THEME_STORAGE_KEY))
  } catch {
    return UNSET_MODE
  }
}

function isLinked(): boolean {
  linked ??= !IS_LITE && LINK_PATH.test(window.location.pathname) && LINK_QUERY.test(window.location.search)
  return linked
}

function getDarkMap(): boolean {
  if (pickedDarkMap !== null) return pickedDarkMap
  try {
    return window.localStorage.getItem(DARK_MAP_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

/** Puts the current theme on <html> and the theme-color tag. Safe to call at any time. */
export function applyTheme() {
  const root = document.documentElement
  const set = resolveTheme(getMode(), window.matchMedia(DARK_QUERY).matches)
  const look = isLinked() && set === 'light' ? 'dark' : set
  if (root.dataset.theme !== look) {
    // Without this every element with a colour transition fades on its own clock.
    root.setAttribute('data-theme-switching', '')
    root.dataset.theme = look
    requestAnimationFrame(() => requestAnimationFrame(() => root.removeAttribute('data-theme-switching')))
  }
  if (look !== 'light' && (isLinked() || getDarkMap())) root.setAttribute('data-map-look', look)
  else root.removeAttribute('data-map-look')
  // Never in JSX: React would add a second one beside the tag the inline script had already recoloured.
  let tag = document.querySelector('meta[name="theme-color"]')
  if (!tag) {
    tag = document.createElement('meta')
    tag.setAttribute('name', 'theme-color')
    document.head.appendChild(tag)
  }
  tag.setAttribute('content', themeColor(look, window.location.pathname))
}

export function setThemeMode(mode: ThemeMode) {
  linked = false
  picked = mode
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode)
    picked = null
  } catch { /* kept in `picked` */ }
  applyTheme()
  listeners.forEach(listener => listener())
}

export function setDarkMap(on: boolean) {
  linked = false
  pickedDarkMap = on
  try {
    window.localStorage.setItem(DARK_MAP_STORAGE_KEY, String(on))
    pickedDarkMap = null
  } catch { /* kept in `pickedDarkMap` */ }
  applyTheme()
  listeners.forEach(listener => listener())
}

/** Follows the system setting and other tabs. Returns the cleanup. */
export function watchTheme(): () => void {
  const media = window.matchMedia(DARK_QUERY)
  const onStorage = (event: StorageEvent) => {
    // A null key is storage being cleared.
    if (event.key !== null && event.key !== THEME_STORAGE_KEY && event.key !== DARK_MAP_STORAGE_KEY) return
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

export function useDarkMap(): boolean {
  return useSyncExternalStore(subscribe, getDarkMap, () => false)
}

function subscribeMapLook(listener: () => void) {
  const observer = new MutationObserver(listener)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-map-look'] })
  return () => observer.disconnect()
}

/** What the FDTJ map wears now: light unless the experiment is on. */
export function useMapLook(): ThemeLook {
  return useSyncExternalStore(subscribeMapLook, () => (document.documentElement.dataset.mapLook ?? 'light') as ThemeLook, () => 'light')
}
