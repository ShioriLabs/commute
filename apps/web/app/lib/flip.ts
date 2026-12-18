/*
 * Shared FLIP measuring for progress-driven morphs. A morph's root carries
 * [data-flip-root] and sets --flip-p (0..1) from its own source (sheet height,
 * scroll, a drag); writeFlip stores on each travelling piece how far it goes,
 * and the [data-flip*] rules in app.css do the rest per frame without renders:
 *
 *   data-flip            travels by p × (dx, dy), gone in one step at p = 1
 *                        (dx and scale follow --flip-lead instead when the root sets it)
 *   data-flip="width"    also widens from its own width to its twin's
 *   data-flip="scale"    also scales to its twin's size, from the top left
 *   data-flip-to         the twin: appears in that same step
 *   data-flip-out        fades over the first half (also data-flip-unpaired)
 *   data-flip-in         fades in over the second half
 */

export type FlipSize = 'width' | 'scale'

/** Layout offset of `el` from `root`, ignoring transforms, so a morph in flight never skews the measure. */
export function layoutOffset(el: HTMLElement, root: HTMLElement): { x: number, y: number } {
  let x = 0
  let y = 0
  let node: HTMLElement | null = el
  while (node && node !== root) {
    x += node.offsetLeft
    y += node.offsetTop
    const parent = node.offsetParent as HTMLElement | null
    if (!parent || !root.contains(parent)) {
      // offsetParent skipped past root: express what's left relative to root.
      const r = root.getBoundingClientRect()
      const p = parent?.getBoundingClientRect() ?? { left: 0, top: 0 }
      return { x: x + p.left - r.left, y: y + p.top - r.top }
    }
    // offsetLeft starts inside the parent's border.
    if (parent !== root) {
      x += parent.clientLeft
      y += parent.clientTop
    }
    node = parent
  }
  return { x, y }
}

// How much bigger the twin is: by font size for headings and wrapping text, else by height.
function scaleTo(from: HTMLElement, to: HTMLElement): number {
  const fromHeading = from.matches('h1, h2') ? from : from.querySelector<HTMLElement>('h1, h2')
  const toHeading = to.matches('h1, h2') ? to : to.querySelector<HTMLElement>('h1, h2')
  if (fromHeading && toHeading) return parseFloat(getComputedStyle(toHeading).fontSize) / parseFloat(getComputedStyle(fromHeading).fontSize)
  // Text that may wrap: height would count lines, the font size doesn't.
  if (from.hasAttribute('data-morph-text') || to.hasAttribute('data-morph-text')) {
    return parseFloat(getComputedStyle(to).fontSize) / parseFloat(getComputedStyle(from).fontSize)
  }
  return from.offsetHeight > 0 ? to.offsetHeight / from.offsetHeight : 1
}

interface FlipOptions {
  // What each side's offset is measured from; the two roots coincide on screen when p = 1.
  fromRoot: HTMLElement
  toRoot: HTMLElement
  size?: FlipSize
}

// Fractional, unlike offsetWidth: a 58.4px name held at 58px ellipsizes (Windows text is fractional).
function usedWidth(el: HTMLElement): number {
  const width = parseFloat(getComputedStyle(el).width)
  return Number.isFinite(width) ? width : el.offsetWidth
}

/** Pairs `from` with its twin `to`: tags `from` and writes how far it travels. */
export function writeFlip(from: HTMLElement, to: HTMLElement, { fromRoot, toRoot, size }: FlipOptions): void {
  delete from.dataset.flipUnpaired
  from.dataset.flip = size ?? ''
  const a = layoutOffset(from, fromRoot)
  const b = layoutOffset(to, toRoot)
  from.style.setProperty('--flip-dx', `${b.x - a.x}px`)
  from.style.setProperty('--flip-dy', `${b.y - a.y}px`)
  if (size === 'scale') from.style.setProperty('--flip-s', String(scaleTo(from, to)))
  if (size === 'width') {
    // Its own resting width, with the morph's width rules off for the read.
    from.dataset.flipMeasuring = ''
    from.style.setProperty('--flip-w0', `${usedWidth(from)}px`)
    delete from.dataset.flipMeasuring
    from.style.setProperty('--flip-w', `${usedWidth(to)}px`)
  }
}

/** A piece with no twin: it fades out with the first half instead of travelling. */
export function clearFlip(from: HTMLElement): void {
  for (const name of ['--flip-dx', '--flip-dy', '--flip-s', '--flip-w0', '--flip-w']) from.style.removeProperty(name)
  delete from.dataset.flip
  from.dataset.flipUnpaired = ''
}
