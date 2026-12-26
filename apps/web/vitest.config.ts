import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

/** Its own config, since vitest fails on the app's plugins. Repeat their aliases here. */
export default defineConfig({
  resolve: {
    alias: {
      '~': fileURLToPath(new URL('./app', import.meta.url)),
      'utils': fileURLToPath(new URL('./utils', import.meta.url)),
      '@schema/response': fileURLToPath(new URL('../api/src/models/response.ts', import.meta.url)),
      '@schema': fileURLToPath(new URL('../api/src/db/schemas', import.meta.url))
    }
  },
  test: {
    // With .tsx, or those tests are silently skipped.
    include: [
      'utils/**/*.test.{ts,tsx}',
      'app/**/*.test.{ts,tsx}',
      'functions/**/*.test.{ts,tsx}',
      'scripts/**/*.test.{ts,tsx}'
    ]
  }
})
