/** The part of the screen covered by the map's chrome. Pure, since the frame loop can't read state. */

export interface SurfaceInsetInput {
  /** A pane on desktop, a sheet on phones. */
  isDesktop: boolean
  /** Station, hub or fare. */
  surfaceOpen: boolean
  /** The chip shows then. */
  hasPair: boolean
  viewportH: number
  /** SIDE_PANE_OCCUPIED_PX. */
  panePx: number
  /** PEEK_FRACTION. */
  peekFraction: number
  /** The chip's height, without a surface. */
  chipPx: number
  /** The rail's height, or 0 for a bare pill. */
  railCardPx?: number
  /** Phones: the floating header, or 0. */
  headerPx?: number
  /** Phones: the actions above the sheet. */
  dockPx?: number
}

export interface SurfaceInset {
  left: number
  /** The rail's height, only without a route on desktop. */
  top: number
  bottom: number
}

/** Always the peek height, since the sheet doesn't report its snap. An open surface replaces the chip. */
export function surfaceInset({
  isDesktop,
  surfaceOpen,
  hasPair,
  viewportH,
  panePx,
  peekFraction,
  chipPx,
  railCardPx = 0,
  headerPx = 0,
  dockPx = 0
}: SurfaceInsetInput): SurfaceInset {
  if (isDesktop) {
    // With a pair the rail covers the left, like the pane; use the larger. Without one it only
    // covers the top.
    const railLeft = hasPair ? panePx : 0
    return {
      left: Math.max(surfaceOpen ? panePx : 0, railLeft),
      top: hasPair ? 0 : railCardPx,
      bottom: 0
    }
  }
  // Phones: the header above, the sheet below.
  if (surfaceOpen) return { left: 0, top: headerPx, bottom: Math.round(viewportH * peekFraction) + dockPx }
  return { left: 0, top: 0, bottom: hasPair ? chipPx : 0 }
}
