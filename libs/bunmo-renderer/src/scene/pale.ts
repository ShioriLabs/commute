import { EDGE } from './style'

const channels = (color: string) => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16))

/** WCAG contrast against white. */
function onWhite(rgb: number[]): number {
  const [r, g, b] = rgb.map(v => v / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05)
}

/** A darker shade to edge a line with, when its own colour is too pale to see on white. */
export function edgeOf(color: string): string | null {
  const rgb = channels(color)
  if (onWhite(rgb) >= EDGE.below) return null
  let k = 1
  while (onWhite(rgb.map(v => v * k)) < EDGE.contrast) k -= 0.01
  return '#' + rgb.map(v => Math.floor(v * k).toString(16).padStart(2, '0')).join('').toUpperCase()
}
