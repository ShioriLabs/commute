/**
 * A box that grows out of a control and plays by itself. For drags, see flip.ts. A ghost fades one
 * copy into another as it travels. Never drive it from React; the map renders every frame.
 */

export interface MorphEnd {
  /** Where it is, and what the ghost copies. */
  rect: DOMRect
  el: HTMLElement
}

/** How the ghost looks at the start. */
export interface MorphSurface {
  radius: string
  background: string
  shadow: string
  backdrop: string
}

/** Read again on close, to shrink back into. */
export interface MorphOrigin {
  measure: () => { end: MorphEnd, surface: MorphSurface } | null
  /** How the rest arrives: faded in, or unrolled from under the box. */
  reveal?: 'fade' | 'unroll'
}

/** --ease-ios-spring, for WAAPI. */
export const EASE = 'cubic-bezier(0.36, 0.66, 0.04, 1)'

/** One timing for every morph. The fades overlap, so the box is never empty. */
export const MORPH_TIMING = {
  travel: 180,
  out: { duration: 80, easing: EASE },
  in: { duration: 140, easing: EASE }
}
/** Parts of the travel. The glass holds until the copy is in. */
const FILL_OUT: [number, number] = [0.7, 1]
const FILL_IN: [number, number] = [0, 0.3]

export function surfaceOf(el: HTMLElement): MorphSurface {
  const style = getComputedStyle(el)
  return { radius: style.borderTopLeftRadius, background: style.backgroundColor, shadow: style.boxShadow, backdrop: style.backdropFilter }
}

function copyOf(el: HTMLElement, rect: DOMRect): HTMLElement {
  const copy = el.cloneNode(true) as HTMLElement
  copy.removeAttribute('id')
  for (const node of copy.querySelectorAll('[id]')) node.removeAttribute('id')
  // Without the twin tags, or it hides too.
  copy.removeAttribute('data-open-twin')
  copy.setAttribute('inert', '')
  Object.assign(copy.style, {
    position: 'absolute',
    left: '0',
    top: '0',
    margin: '0',
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    boxSizing: 'border-box',
    visibility: 'visible',
    // Or it replays the entrance.
    animation: 'none'
  })
  return copy
}

const box = (r: DOMRect) => ({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` })

export class BoxGhost {
  private readonly root: HTMLElement
  /** Fill and glass, so they can fade apart from the clip. */
  private readonly fill: HTMLElement
  private readonly sourceCopy: HTMLElement
  private targetCopy: HTMLElement | null = null
  private targetRadius = '0px'
  private running: Animation[] = []
  private travel: { animation: Animation, from: Keyframe, to: Keyframe } | null = null

  constructor(private readonly source: MorphEnd, private readonly surface: MorphSurface, zIndex: string) {
    this.root = document.createElement('div')
    this.root.setAttribute('aria-hidden', 'true')
    this.root.dataset.boxGhost = ''
    Object.assign(this.root.style, {
      position: 'fixed',
      overflow: 'hidden',
      pointerEvents: 'none',
      zIndex,
      borderRadius: surface.radius,
      boxShadow: surface.shadow,
      ...box(source.rect)
    })
    this.fill = document.createElement('div')
    Object.assign(this.fill.style, { position: 'absolute', inset: '0', background: surface.background, backdropFilter: surface.backdrop })
    this.root.appendChild(this.fill)
    this.sourceCopy = copyOf(source.el, source.rect)
    // The ghost has the surface; the copy brings the insides.
    Object.assign(this.sourceCopy.style, { background: 'transparent', boxShadow: 'none', backdropFilter: 'none' })
    this.root.appendChild(this.sourceCopy)
    document.body.appendChild(this.root)
  }

  /** Where the clip is now. */
  current(): DOMRect {
    return this.root.getBoundingClientRect()
  }

  private stop() {
    for (const animation of this.running) {
      // Stay where it stopped.
      try {
        animation.commitStyles()
      } catch {
        // Already removed.
      }
      animation.cancel()
    }
    this.running = []
  }

  /** A linear fade over [start, end]. */
  private fade(el: HTMLElement, from: string, to: string, [start, end]: [number, number], duration: number) {
    this.play(el, [{ opacity: from }, { opacity: to }], { delay: duration * start, duration: duration * (end - start), easing: 'linear' })
  }

  private play(el: HTMLElement, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
    const animation = el.animate(keyframes, { fill: 'forwards', ...options })
    this.running.push(animation)
    return animation.finished.then(() => true, () => false)
  }

  /** Travel to the target, or jump when `instant`. True on landing, false when interrupted. */
  open(target: MorphEnd, instant = false): Promise<boolean> {
    this.stop()
    const duration = instant ? 0 : MORPH_TIMING.travel
    // Tinted boxes get their greys from a parent, so copy that.
    if (target.el.closest('[data-tinted-boxes]')) this.root.setAttribute('data-tinted-boxes', '')
    this.targetCopy = copyOf(target.el, target.rect)
    this.targetCopy.style.opacity = '0'
    this.root.appendChild(this.targetCopy)
    this.targetRadius = getComputedStyle(target.el).borderTopLeftRadius
    const from = this.current()
    const keyframes: [Keyframe, Keyframe] = [
      { ...box(from), borderRadius: this.surface.radius, boxShadow: this.surface.shadow },
      { ...box(target.rect), borderRadius: this.targetRadius, boxShadow: 'none' }
    ]
    const landed = this.play(this.root, keyframes, { duration, easing: EASE })
    this.travel = { animation: this.running[this.running.length - 1]!, from: keyframes[0], to: keyframes[1] }
    void this.play(this.sourceCopy, [{ opacity: '1' }, { opacity: '0' }], instant ? {} : MORPH_TIMING.out)
    void this.play(this.targetCopy, [{ opacity: '0' }, { opacity: '1' }], instant ? {} : MORPH_TIMING.in)
    this.fade(this.fill, '1', '0', FILL_OUT, duration)
    return landed
  }

  /** The target moved, so land there instead. */
  retarget(rect: DOMRect) {
    const travel = this.travel
    if (!travel || !this.targetCopy || travel.animation.playState === 'idle') return
    travel.to = { ...travel.to, ...box(rect) }
    ;(travel.animation.effect as KeyframeEffect).setKeyframes([travel.from, travel.to])
    Object.assign(this.targetCopy.style, { width: `${rect.width}px`, height: `${rect.height}px` })
  }

  /** Back to the source. True on landing. */
  back(to: DOMRect): Promise<boolean> {
    const duration = MORPH_TIMING.travel
    const from = this.current()
    // Start each fade from where it is.
    const sourceAt = getComputedStyle(this.sourceCopy).opacity
    const targetAt = this.targetCopy ? getComputedStyle(this.targetCopy).opacity : '0'
    this.travel = null
    const fillAt = getComputedStyle(this.fill).opacity
    const radiusAt = getComputedStyle(this.root).borderTopLeftRadius
    const shadowAt = getComputedStyle(this.root).boxShadow
    this.stop()
    const landed = this.play(this.root, [
      { ...box(from), borderRadius: radiusAt, boxShadow: shadowAt },
      { ...box(to), borderRadius: this.surface.radius, boxShadow: this.surface.shadow }
    ], { duration, easing: EASE })
    if (this.targetCopy) void this.play(this.targetCopy, [{ opacity: targetAt }, { opacity: '0' }], MORPH_TIMING.out)
    this.fade(this.fill, fillAt, '1', FILL_IN, duration)
    void this.play(this.sourceCopy, [{ opacity: sourceAt }, { opacity: '1' }], MORPH_TIMING.in)
    return landed
  }

  remove() {
    for (const animation of this.running) animation.cancel()
    this.running = []
    this.root.remove()
  }
}
