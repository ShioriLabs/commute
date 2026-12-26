import { readFileSync, readdirSync } from 'node:fs'
import { expect, it } from 'vitest'

/**
 * White and hex classes ignore the theme; use ground, paper, raised, edge or ink. The exceptions,
 * and how many lines use them.
 */
const FIXED: Record<string, number> = {
  // Roundels and station dots
  'app/components/line-roundel.tsx': 1,
  'app/components/line-strip/station-row.tsx': 2,
  'app/components/fare-sheet/journey-cards.tsx': 4,
  'app/components/fare-sheet/car-position-hint.tsx': 1,
  // A sign's own plate
  'app/components/station-exits.tsx': 1,
  // A dark sign in every theme
  'app/components/search-console.tsx': 5,
  // On the brand pink
  'app/components/nav-buttons/rail-card.tsx': 1,
  'app/components/nav-buttons/sheet-button.tsx': 1,
  // The map and the trains
  'app/routes/map.tsx': 1,
  'app/routes/settings/android-prereg.tsx': 1,
  'app/components/map-gl-debug.tsx': 1
}

const UNTHEMED = /(?<![\w-])(?:bg|divide|border|ring|from|to|via)-white\b|(?:bg|text|border|ring|from|to|via|fill)-\[#/

it('has no new colour classes that ignore the theme', () => {
  const found: Record<string, number> = {}
  for (const file of readdirSync('app', { recursive: true, encoding: 'utf8' }).filter(name => name.endsWith('.tsx')).map(name => `app/${name}`)) {
    const count = readFileSync(file, 'utf8').split('\n').filter(line => UNTHEMED.test(line)).length
    if (count) found[file] = count
  }
  expect(found).toEqual(FIXED)
})
