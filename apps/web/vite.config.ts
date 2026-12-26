import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { cloudflare } from '@cloudflare/vite-plugin'
import { reactRouter } from '@react-router/dev/vite'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, type Plugin } from 'vite'
import tsconfigPaths from 'vite-tsconfig-paths'
import { IS_LITE_BUILD, LITE_HOST } from './scripts/lite-flag'

/**
 * In dev, import each Phosphor icon by itself. The whole library blocks a cold load for 5s. Only
 * rewrites plain named imports.
 */
function phosphorPerIconDev(): Plugin {
  const barrelImportPattern = /import\s*\{([^}]*)\}\s*from\s*(['"])@phosphor-icons\/react\2/g
  const plainSpecifierPattern = /^([A-Za-z][A-Za-z0-9]*?)(Icon)?$/

  return {
    name: 'phosphor-per-icon-dev',
    apply: 'serve',
    enforce: 'pre',
    transform(code, id) {
      if (id.includes('node_modules')) return null
      if (!/\.[cm]?[jt]sx?$/.test(id.split('?')[0])) return null
      if (!code.includes('@phosphor-icons/react')) return null

      const rewritten = code.replace(barrelImportPattern, (statement, specifierList: string, quote: string) => {
        const specifiers = specifierList.split(',').map(s => s.trim()).filter(Boolean)
        const perIconImports: string[] = []

        for (const specifier of specifiers) {
          const match = plainSpecifierPattern.exec(specifier)
          if (!match) return statement
          // That file exports both names.
          perIconImports.push(`import { ${specifier} } from ${quote}@phosphor-icons/react/dist/icons/${match[1]}${quote}`)
        }
        if (perIconImports.length === 0) return statement

        // Keep the line count, since there is no source map.
        const originalLineBreaks = statement.split('\n').length - 1
        return perIconImports.join('; ') + '\n'.repeat(originalLineBreaks)
      })

      if (rewritten === code) return null
      return { code: rewritten, map: null }
    }
  }
}

// Stable-URL copies of the map's tap targets, for the Android app.
//
// The web imports app/data/points.json with `?url`, so it ships content-hashed
// under /assets/ and never goes stale behind the service worker — see
// docs/fdtj-map-points.md for why the source must stay in app/. A hashed name
// is no use to an installed app, though: it can't know the next build's hash.
// So the same bytes are also emitted at /maps/fdtj/<name>, revalidated every
// five minutes (public/_headers), which lets a tap-target fix reach the app
// with a web deploy instead of an app release. Served from app/data in dev too,
// so a debug build pointed at `pnpm dev` sees edits as they are made.
// The traced lines and the artwork's corridors are the app's too: it isolates a
// line and draws a route over the same geometry the web does.
const APP_MAP_DATA = ['points.json', 'label-points.json', 'map-lines.json', 'map-corridors.json']

function appMapData(): Plugin {
  const source = (name: string) => readFileSync(fileURLToPath(new URL(`./app/data/${name}`, import.meta.url)))

  return {
    name: 'app-map-data',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = APP_MAP_DATA.find(file => req.url?.split('?')[0] === `/maps/fdtj/${file}`)
        if (!name) return next()
        res.setHeader('Content-Type', 'application/json')
        res.end(source(name))
      })
    },
    generateBundle() {
      // The client build only: the SSR bundle is never served as static files.
      if (this.environment.name !== 'client') return
      for (const name of APP_MAP_DATA) {
        this.emitFile({ type: 'asset', fileName: `maps/fdtj/${name}`, source: source(name) })
      }
    }
  }
}

export default defineConfig({
  plugins: [
    phosphorPerIconDev(),
    appMapData(),
    tailwindcss(),
    reactRouter(),
    tsconfigPaths(),
    // Writes the config Workers needs, so only Apache goes without. inspectorPort is fixed; see
    // docs/dev-ports.md.
    ...(IS_LITE_BUILD && LITE_HOST === 'apache' ? [] : [cloudflare({ inspectorPort: 9234 })])
  ],
  // Fixed. apps/data-platform has 5174.
  server: { port: 5173, strictPort: true },
  define: {
    __APP_VERSION__: JSON.stringify(process.env.npm_package_version)
  }
})
