import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DARK_MAP_STORAGE_KEY,
  LOOK_COLORS,
  THEME_BOOT_SOURCE,
  THEME_STORAGE_KEY,
  UNSET_MODE,
  applyTheme,
  parseThemeMode,
  resolveTheme,
  setDarkMap,
  setThemeMode,
  themeColor,
  watchTheme
} from './theme'

// One window for both the inline script and the module: they have to agree.
function fakeWindow({ stored = null, dark = false, path = '/', search = '', blocked = false }: {
  stored?: string | null
  dark?: boolean
  path?: string
  search?: string
  blocked?: boolean
} = {}) {
  const attributes: Record<string, string> = {}
  const tag = {
    content: '',
    setAttribute(name: string, value: string) {
      if (name === 'content') this.content = value
    }
  }
  const handlers: Record<string, (event: unknown) => void> = {}
  const media = {
    matches: dark,
    addEventListener: (_: string, handler: () => void) => { handlers.system = handler },
    removeEventListener: () => { delete handlers.system }
  }
  const store = new Map<string, string>(stored === null ? [] : [[THEME_STORAGE_KEY, stored]])
  const guard = () => {
    if (blocked) throw new Error('SecurityError')
  }
  const root = {
    dataset: {
      get theme() {
        return attributes['data-theme']
      },
      set theme(value) {
        attributes['data-theme'] = value!
      }
    },
    setAttribute: (name: string, value: string) => void (attributes[name] = value),
    removeAttribute: (name: string) => void (delete attributes[name])
  }
  const w = {
    localStorage: {
      getItem: (key: string) => {
        guard()
        return store.get(key) ?? null
      },
      setItem: (key: string, value: string) => {
        guard()
        store.set(key, value)
      }
    },
    matchMedia: () => media,
    location: { pathname: path, search },
    document: { documentElement: root, querySelector: () => null, createElement: () => tag, head: { appendChild: () => {} } },
    addEventListener: (type: string, handler: (event: unknown) => void) => { handlers[type] = handler },
    removeEventListener: (type: string) => { delete handlers[type] }
  }
  return { w, attributes, tag, handlers, media, store }
}

function install(options?: Parameters<typeof fakeWindow>[0]) {
  const fake = fakeWindow(options)
  vi.stubGlobal('window', fake.w)
  vi.stubGlobal('document', fake.w.document)
  vi.stubGlobal('requestAnimationFrame', (callback: () => void) => {
    callback()
    return 0
  })
  return fake
}

const boot = (fake: ReturnType<typeof fakeWindow>) =>
  (new Function('window', THEME_BOOT_SOURCE) as (w: unknown) => void)(fake.w)

afterEach(() => vi.unstubAllGlobals())

describe('modes', () => {
  it('follows the system only between light and dark', () => {
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme('black', false)).toBe('black')
  })

  it('reads an unknown value as system, and nothing stored as the default', () => {
    expect(parseThemeMode('sepia')).toBe('system')
    expect(parseThemeMode(null)).toBe(UNSET_MODE)
  })
})

describe('the inline script', () => {
  it.each([
    ...['light', 'dark', 'black', 'system', 'sepia', '', null].flatMap(stored =>
      [true, false].flatMap(dark => ['/', '/map', '/fare', '/mapping'].map(path => ({ stored, dark, path, blocked: false })))),
    { stored: 'dark', dark: true, path: '/', blocked: true }
  ])('agrees with the module: $stored, system dark $dark, $path, blocked $blocked', (options) => {
    const early = fakeWindow(options)
    boot(early)
    const late = install(options)
    applyTheme()
    expect(early.attributes['data-theme']).toBe(late.attributes['data-theme'])
    expect(early.tag.content).toBe(late.tag.content)
  })
})

describe('switching', () => {
  it('stores the pick and recolours the browser chrome', () => {
    const { attributes, tag, store } = install({ path: '/fare' })
    setThemeMode('black')
    expect(store.get(THEME_STORAGE_KEY)).toBe('black')
    expect(attributes).toEqual({ 'data-theme': 'black' })
    expect(tag.content).toBe(themeColor('black', '/fare'))
  })

  it('follows the system while the page is open, and stops when told', () => {
    const { attributes, handlers, media } = install({ stored: 'system' })
    const stop = watchTheme()
    media.matches = true
    handlers.system!({})
    expect(attributes['data-theme']).toBe('dark')
    stop()
    expect(handlers).toEqual({})
  })

  it('follows a pick made in another tab', () => {
    const { attributes, handlers, store } = install()
    watchTheme()
    store.set(THEME_STORAGE_KEY, 'dark')
    handlers.storage!({ key: 'saved-stations' })
    expect(attributes['data-theme']).toBeUndefined()
    handlers.storage!({ key: THEME_STORAGE_KEY })
    expect(attributes['data-theme']).toBe('dark')
  })

  it('darkens the map only when asked, and only on a dark theme', () => {
    const { attributes, store } = install({ stored: 'dark' })
    applyTheme()
    expect(attributes['data-map-look']).toBeUndefined()
    setDarkMap(true)
    expect(store.get(DARK_MAP_STORAGE_KEY)).toBe('true')
    expect(attributes['data-map-look']).toBe('dark')
    setThemeMode('black')
    expect(attributes['data-map-look']).toBe('black')
    setThemeMode('light')
    expect(attributes['data-map-look']).toBeUndefined()
  })

  it.each(['light', 'dark', 'black'])('has the inline script agree about the map on %s', (stored) => {
    const early = fakeWindow({ stored })
    early.store.set(DARK_MAP_STORAGE_KEY, 'true')
    boot(early)
    expect(early.attributes['data-map-look']).toBe(stored === 'light' ? undefined : stored)
  })

  describe('the /map?dark=true link', () => {
    const visit = async (options: Parameters<typeof fakeWindow>[0]) => {
      const early = fakeWindow(options)
      boot(early)
      const late = install(options)
      vi.resetModules()
      const theme = await import('./theme')
      theme.applyTheme()
      expect(early.attributes).toEqual(late.attributes)
      return { ...late, theme }
    }

    it.each([['light', 'dark'], [null, 'dark'], ['dark', 'dark'], ['black', 'black']])('shows the dark map over %s as %s, storing nothing', async (stored, look) => {
      const { attributes, store } = await visit({ stored, path: '/map', search: '?station=KCI-MRI&dark=true' })
      expect(attributes).toEqual({ 'data-theme': look, 'data-map-look': look })
      expect([...store.keys()]).toEqual(stored === null ? [] : [THEME_STORAGE_KEY])
    })

    it.each([['/map', '?dark=false'], ['/map', '?dark=trueish'], ['/fare', '?dark=true']])('ignores %s%s', async (path, search) => {
      const { attributes } = await visit({ stored: 'light', path, search })
      expect(attributes).toEqual({ 'data-theme': 'light' })
    })

    it('lasts the visit, until a theme is picked', async () => {
      const { w, attributes, theme } = await visit({ stored: 'light', path: '/map', search: '?dark=true' })
      w.location = { pathname: '/', search: '' }
      theme.applyTheme()
      expect(attributes['data-theme']).toBe('dark')
      theme.setThemeMode('light')
      expect(attributes).toEqual({ 'data-theme': 'light' })
    })
  })

  // Last: with storage blocked the pick lives in the module.
  it('still switches with storage blocked', () => {
    const { attributes } = install({ blocked: true })
    setThemeMode('dark')
    applyTheme()
    expect(attributes['data-theme']).toBe('dark')
  })
})

it('keeps the inlined colours the same as app.css', () => {
  const css = readFileSync(new URL('../app.css', import.meta.url), 'utf8')
  const block = (start: string) => css.slice(css.indexOf(start), css.indexOf('}', css.indexOf(start)))
  const blocks = { light: block('@theme static {'), dark: block('html[data-theme=\'dark\'] {'), black: block('html[data-theme=\'black\'] {') }
  for (const [look, { canvas, ground }] of Object.entries(LOOK_COLORS)) {
    expect(blocks[look as keyof typeof blocks]).toContain(`--color-canvas: ${canvas};`)
    expect(blocks[look as keyof typeof blocks]).toContain(`--color-ground: ${ground};`)
  }
})
