export function getForegroundColor(backgroundColor: string): 'LIGHT' | 'DARK' {
  if (backgroundColor.startsWith('#')) {
    backgroundColor = backgroundColor.slice(1)
  }

  if (backgroundColor.length === 3) {
    backgroundColor = backgroundColor.split('').map(c => c + c).join('')
  }

  const r = parseInt(backgroundColor.substring(0, 2), 16)
  const g = parseInt(backgroundColor.substring(2, 4), 16)
  const b = parseInt(backgroundColor.substring(4, 6), 16)

  const luminance = (0.299 * r + 0.587 * g + 0.114 * b)

  return luminance > 186 ? 'DARK' : 'LIGHT'
}

export function hexToRgb01(color: string): [number, number, number] {
  let hex = color.replace(/^#/, '')
  if (hex.length === 3) {
    hex = hex.split('').map(c => c + c).join('')
  }
  return [
    parseInt(hex.substring(0, 2), 16) / 255,
    parseInt(hex.substring(2, 4), 16) / 255,
    parseInt(hex.substring(4, 6), 16) / 255
  ]
}

/** A line's colour washed into the theme's card surface: `tintFactor` of it, the rest paper. A CSS value, not a hex. */
export function getTintFromColor(color: string, tintFactor = 0.2, darkExtra = 0): string {
  const share = `${+(tintFactor * 100).toFixed(2)}%`
  const amount = darkExtra ? `calc(${share} + ${+(darkExtra * 100).toFixed(2)}% * var(--dark, 0))` : share
  return `color-mix(in srgb, ${color} ${amount}, var(--color-paper))`
}
