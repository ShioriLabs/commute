import { defineConfig } from 'vitest/config'

/** Plain Node; src/test-helpers.ts fakes the platform. */
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs']
  }
})
