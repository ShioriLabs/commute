import type { Location } from 'react-router'

/*
 * Phone home's sheets are its child routes, like the desktop pane's pages
 * (desktop-pane.tsx): an entry opened from a rail card carries this state, which
 * tells routes/home.tsx to keep the feed and lay the sheet over it. Without it
 * the same URL is its own page.
 */
export const SHEET_ENTRY = { sheet: true } as const

export function isSheetEntry(location: Location): boolean {
  return (location.state as Partial<typeof SHEET_ENTRY> | null)?.sheet === true
}
