import type { Location } from 'react-router'

/**
 * Marks an entry opened from a card, so routes/home.tsx lays the sheet over the feed. Without it,
 * the URL is its own page.
 */
export const SHEET_ENTRY = { sheet: true } as const

export function isSheetEntry(location: Location): boolean {
  return (location.state as Partial<typeof SHEET_ENTRY> | null)?.sheet === true
}
