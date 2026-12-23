import { readFileSync } from 'node:fs'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

/** Puts the logo in the page itself, so the splash shows before any script loads. */
function splash(): Plugin {
  return {
    name: 'bunmo-splash',
    transformIndexHtml(html) {
      let letter = 0
      const logo = readFileSync(new URL('./src/assets/bunmo.svg', import.meta.url), 'utf8')
        .replace('<svg', '<svg aria-hidden="true"')
        .replace(/<g>/g, () => `<g style="animation-delay: ${250 + 35 * letter++}ms">`)
      return html.replace('<!--wordmark-->', logo)
    }
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), splash()],
  // Fixed port: docs/dev-ports.md
  server: { port: 5175, strictPort: true }
})
