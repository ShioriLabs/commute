/** The card to sheet morph. Closed, the sheet's box is mapped onto the card's. */

export interface Box {
  left: number
  top: number
  width: number
  height: number
}

export interface MorphStyle {
  /** Needs `transform-origin: top left`. */
  transform: string
  /** Already divided by the scale. */
  radius: string
}

/** Everything that moves an element. Tailwind v4 uses `scale` and the like, and would animate the reset. */
const DISPLACING_PROPERTIES = ['transform', 'scale', 'rotate', 'translate'] as const

/** An empty value gives it back to the class. */
function restore(element: HTMLElement, property: string, value: string) {
  if (value) element.style.setProperty(property, value)
  else element.style.removeProperty(property)
}

/**
 * The box without transforms. getBoundingClientRect() includes them, and both boxes have one when
 * measured.
 */
export function measureBox(element: HTMLElement): Box {
  const inlineTransition = element.style.getPropertyValue('transition')
  const inlineDisplacements = DISPLACING_PROPERTIES.map(p => element.style.getPropertyValue(p))

  element.style.setProperty('transition', 'none')
  DISPLACING_PROPERTIES.forEach(property => element.style.setProperty(property, 'none'))

  const { left, top, width, height } = element.getBoundingClientRect()

  DISPLACING_PROPERTIES.forEach((property, index) => restore(element, property, inlineDisplacements[index]))

  // Flush before transitions return, or the reset animates.
  void element.offsetWidth
  restore(element, 'transition', inlineTransition)

  return { left, top, width, height }
}

/** Null when a box has no area; never return a broken transform, whose end event never comes. */
export function morphStyle(from: Box, to: Box, cornerRadius: number): MorphStyle | null {
  const hasArea = from.width > 0 && from.height > 0 && to.width > 0 && to.height > 0
  if (!hasArea) return null

  const scaleX = from.width / to.width
  const scaleY = from.height / to.height
  const dx = from.left - to.left
  const dy = from.top - to.top

  // The scale distorts the corners, so divide by it. The same goes for borders and shadows.
  return {
    transform: `translate(${dx}px, ${dy}px) scale(${scaleX}, ${scaleY})`,
    radius: `${cornerRadius / scaleX}px / ${cornerRadius / scaleY}px`
  }
}

export type CubicBezier = readonly [x1: number, y1: number, x2: number, y2: number]

/** `x` is the time, from 0 to 1. Found by halving. */
export function cubicBezierAt([x1, y1, x2, y2]: CubicBezier, x: number): number {
  const at = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s ** 2 * (1 - s) + s ** 3
  let lo = 0
  let hi = 1
  for (let i = 0; i < 32; i++) {
    const mid = (lo + hi) / 2
    if (at(x1, x2, mid) < x) lo = mid
    else hi = mid
  }
  return at(y1, y2, (lo + hi) / 2)
}

/** A CSS linear() with samples of `curve`, for a fade that follows another element. */
export function linearEasing(curve: (x: number) => number, samples = 24): string {
  const values = Array.from({ length: samples + 1 }, (_, i) => +curve(i / samples).toFixed(4))
  return `linear(${values.join(', ')})`
}
