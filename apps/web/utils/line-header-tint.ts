import type { CSSProperties } from 'react'
import { getTintFromColor } from './colors'
import { lineStroke } from './oklch'

// A line surface's header band: the line-card recipe (pale tint, line-colour
// top rule), so a line reads as that line before anything is read.
export function lineHeaderTint(color: string): CSSProperties {
  return {
    backgroundColor: getTintFromColor(color, 0.065),
    borderTop: `4px solid ${lineStroke(color)}`
  }
}

export function lineHeaderDivider(color: string): string {
  return getTintFromColor(color, 0.3)
}
