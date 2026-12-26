import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [tailwindcss()],
  // Fixed port; apps/web owns 5173. See docs/dev-ports.md.
  server: { port: 5174, strictPort: true },
  build: {
    outDir: 'dist',
    rollupOptions: {
      input: {
        // scripts/build-docs.ts generates docs.html before the build.
        main: resolve(import.meta.dirname, 'index.html'),
        docs: resolve(import.meta.dirname, 'docs.html')
      }
    }
  }
})
