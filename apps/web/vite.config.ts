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

export default defineConfig({
  plugins: [
    phosphorPerIconDev(),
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
