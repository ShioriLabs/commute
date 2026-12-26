/**
 * FLIP morphs driven by progress. The root sets --flip-p, writeFlip stores each distance, app.css
 * moves the pieces. `data-flip` travels to its twin `data-flip-to`; `data-flip-out` and
 * `data-flip-in` fade.
 */

export type FlipSize = 'width' | 'scale'

/** Offset from `root` without transforms, so a running morph doesn't skew it. */
export function layoutOffset(el: HTMLElement, root: HTMLElement): { x: number, y: number } {
  let x = 0
  let y = 0
  let node: HTMLElement | null = el
  while (node && node !== root) {
    x += node.offsetLeft
    y += node.offsetTop
    const parent = node.offsetParent as HTMLElement | null
    if (!parent || !root.contains(parent)) {
      // offsetParent went past root.
      const r = root.getBoundingClientRect()
      const p = parent?.getBoundingClientRect() ?? { left: 0, top: 0 }
      return { x: x + p.left - r.left, y: y + p.top - r.top }
    }
    // offsetLeft starts inside the border.
    if (parent !== root) {
      x += parent.clientLeft
      y += parent.clientTop
    }
    node = parent
  }
  return { x, y }
}

/** The twin's scale: by font size for text, else by height. */
function scaleTo(from: HTMLElement, to: HTMLElement): number {
  const fromHeading = from.matches('h1, h2') ? from : from.querySelector<HTMLElement>('h1, h2')
  const toHeading = to.matches('h1, h2') ? to : to.querySelector<HTMLElement>('h1, h2')
  if (fromHeading && toHeading) return parseFloat(getComputedStyle(toHeading).fontSize) / parseFloat(getComputedStyle(fromHeading).fontSize)
  // Lines change the height, not the font size.
  if (from.hasAttribute('data-morph-text') || to.hasAttribute('data-morph-text')) {
    return parseFloat(getComputedStyle(to).fontSize) / parseFloat(getComputedStyle(from).fontSize)
  }
  return from.offsetHeight > 0 ? to.offsetHeight / from.offsetHeight : 1
}

interface FlipOptions {
  /** What each offset is measured from. */
  fromRoot: HTMLElement
  toRoot: HTMLElement
  size?: FlipSize
}

/** Fractional; offsetWidth rounds down and cuts names. */
function usedWidth(el: HTMLElement): number {
  const width = parseFloat(getComputedStyle(el).width)
  return Number.isFinite(width) ? width : el.offsetWidth
}

/** Pair `from` with its twin, and store the distance. */
export function writeFlip(from: HTMLElement, to: HTMLElement, { fromRoot, toRoot, size }: FlipOptions): void {
  delete from.dataset.flipUnpaired
  from.dataset.flip = size ?? ''
  const a = layoutOffset(from, fromRoot)
  const b = layoutOffset(to, toRoot)
  from.style.setProperty('--flip-dx', `${b.x - a.x}px`)
  from.style.setProperty('--flip-dy', `${b.y - a.y}px`)
  if (size === 'scale') from.style.setProperty('--flip-s', String(scaleTo(from, to)))
  if (size === 'width') {
    // Its own width, without the morph's.
    from.dataset.flipMeasuring = ''
    from.style.setProperty('--flip-w0', `${usedWidth(from)}px`)
    delete from.dataset.flipMeasuring
    from.style.setProperty('--flip-w', `${usedWidth(to)}px`)
  }
}

/** No twin, so it only fades. */
export function clearFlip(from: HTMLElement): void {
  for (const name of ['--flip-dx', '--flip-dy', '--flip-s', '--flip-w0', '--flip-w']) from.style.removeProperty(name)
  delete from.dataset.flip
  from.dataset.flipUnpaired = ''
}
