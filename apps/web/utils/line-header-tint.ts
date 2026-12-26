import type { CSSProperties } from 'react'
import { getTintFromColor } from './colors'
import { lineStroke } from './oklch'

/** A pale tint with the line's colour on top. */
export function lineHeaderTint(color: string): CSSProperties {
  return {
    backgroundColor: getTintFromColor(color, 0.065),
    borderTop: `4px solid ${lineStroke(color)}`
  }
}

export function lineHeaderDivider(color: string): string {
  return getTintFromColor(color, 0.3)
}
