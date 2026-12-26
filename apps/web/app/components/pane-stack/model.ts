/** What can be pushed over the map's detail card, where it sits, and when. Pure. */

/** What a pushed card shows. The base card belongs to the map. */
export type PaneDescriptor =
  | { kind: 'station', operator: string, code: string }
  | { kind: 'timetable', operator: string, code: string }
  // The LINE code, not a station's.
  | { kind: 'line', operator: string, code: string }

/** The page a card stands for. The only source of its URL. */
export function paneUrl(pane: PaneDescriptor): string {
  switch (pane.kind) {
    case 'station':
      return `/stations/${pane.operator}/${pane.code}`
    case 'timetable':
      return `/stations/${pane.operator}/${pane.code}/timetable`
    case 'line':
      return `/lines/${pane.operator}/${pane.code}`
  }
}

/** For keys and spotting duplicates. */
export function paneKey(pane: PaneDescriptor): string {
  return `${pane.kind}:${pane.operator}/${pane.code}`
}

/** Keep at 1. react-router handles popstate itself, so Back from a deeper card would tear the map down. */
export const MAX_PANE_STACK_DEPTH = 1

/**
 * Where a card sits, by how many are above it. Keep `16 + x` above zero, or it leaves the screen.
 * The last entry is the clamp.
 */
const DECK_SLOTS = [
  { x: 0, scale: 1 },
  { x: -8, scale: 0.965 }
] as const

export interface DeckGeometry {
  /** In px; negative is left of the top card. */
  x: number
  scale: number
}

export function deckGeometry(above: number): DeckGeometry {
  const slot = DECK_SLOTS[Math.min(Math.max(above, 0), DECK_SLOTS.length - 1)]
  return { x: slot.x, scale: slot.scale }
}

/** Added to --z-index-detail-surface, never used alone. Top card highest. Must stay below the next layer. */
export function deckZ(above: number): number {
  return MAX_PANE_STACK_DEPTH - Math.min(Math.max(above, 0), MAX_PANE_STACK_DEPTH)
}

/** What {@link canPush} needs. */
export interface StackedPane {
  key: string
  /** Leaving, so not a target. */
  exiting: boolean
}

/** Whether a push is allowed. If not, navigate to {@link paneUrl}. */
export function canPush(entries: readonly StackedPane[], pane: PaneDescriptor): boolean {
  // Wait for the exit.
  if (entries.some(entry => entry.exiting)) return false
  if (entries.length >= MAX_PANE_STACK_DEPTH) return false
  // A double click; it's already the top card.
  const top = entries[entries.length - 1]
  return top?.key !== paneKey(pane)
}
