/**
 * Publish line colours as CSS properties, e.g. `--line-KCI-C`. Read them from NETWORK, never copy a
 * hex. Needed without WebGL too.
 */
import { NETWORK } from '../network'

/** Keep in step with `--color-accent` in style.css. GL can't read CSS properties. */
export const ACCENT_HEX = '#f55875'

/** '#f55875' to [0.961, 0.345, 0.459]. */
export function hexToRgbFloat(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  return [
    parseInt(h.slice(0, 2), 16) / 255,
    parseInt(h.slice(2, 4), 16) / 255,
    parseInt(h.slice(4, 6), 16) / 255
  ]
}

/** `--line-<operator>-<code>`, e.g. `--line-LRTJBDB-BK`. */
function lineColorVar(operator: string, code: string): string {
  return `--line-${operator}-${code}`
}

export function applyLineColors(
  target: HTMLElement = document.documentElement
): void {
  for (const line of NETWORK.lines) {
    target.style.setProperty(lineColorVar(line.operator, line.code), line.color)
  }
}
