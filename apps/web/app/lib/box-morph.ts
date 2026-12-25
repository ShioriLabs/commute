/*
 * Time-based box morph for surfaces that open from a control elsewhere on the
 * page (the desktop map's search bar into the OTW card's Dari/Ke box). The
 * progress-driven morphs in flip.ts follow a drag; this one plays on its own.
 *
 * A ghost on <body> clips copies of both ends: the source's copy fades out at
 * the start, the target's fades in towards the end, and the clip travels
 * between their rects. Its last frame is the target exactly, so the real one
 * swaps in without a step. Imperative on purpose: the map re-renders every
 * frame of a fly-to, which would restart anything driven by React state.
 */

export interface MorphEnd {
  // Where the end sits on screen, and the element the ghost copies.
  rect: DOMRect
  el: HTMLElement
}

// The source's look the ghost starts from; the target brings its own in its copy.
export interface MorphSurface {
  radius: string
  background: string
  shadow: string
  backdrop: string
}

// The control a surface opens out of, read again on close for where to shrink back to.
export interface MorphOrigin {
  measure: () => { end: MorphEnd, surface: MorphSurface } | null
  // How the rest of the surface arrives around the box: faded in, or unrolled down from under it.
  reveal?: 'fade' | 'unroll'
}

// --ease-ios-spring, for WAAPI.
export const EASE = 'cubic-bezier(0.36, 0.66, 0.04, 1)'

export interface MorphTiming {
  travel: number
  // The contents' fades. They overlap so the box is never empty.
  out: { duration: number, easing: string }
  in: { delay?: number, duration: number, easing: string }
}

// A search bar and its Dari/Ke box. No delay: the rows have to be readable before the box lands, or the rider waits on it.
export const SEARCH_TIMING: MorphTiming = {
  travel: 180,
  out: { duration: 80, easing: EASE },
  in: { duration: 140, easing: EASE }
}
// The route chip: in step with the route unrolling under the box (app.css).
export const CHIP_TIMING: MorphTiming = {
  travel: 240,
  out: { duration: 60, easing: 'linear' },
  in: { delay: 66, duration: 108, easing: 'linear' }
}
// Fractions of the travel. The source's glass holds until the target's copy is in, so nothing behind it smears through.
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
  // A ghost is never the element: no twin tags, so the open rules don't hide it too.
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
    // A copy of chrome that entered with an animation would replay it here.
    animation: 'none'
  })
  return copy
}

const box = (r: DOMRect) => ({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` })

export class BoxGhost {
  private readonly root: HTMLElement
  // The source's own surface (fill and glass), apart from the clip so it can fade on its own.
  private readonly fill: HTMLElement
  private readonly sourceCopy: HTMLElement
  private targetCopy: HTMLElement | null = null
  private targetRadius = '0px'
  private running: Animation[] = []
  private travel: { animation: Animation, from: Keyframe, to: Keyframe } | null = null

  constructor(private readonly source: MorphEnd, private readonly surface: MorphSurface, private readonly timing: MorphTiming, zIndex: string) {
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
    // The source's own surface is the ghost's: its copy brings only the insides.
    Object.assign(this.sourceCopy.style, { background: 'transparent', boxShadow: 'none', backdropFilter: 'none' })
    this.root.appendChild(this.sourceCopy)
    document.body.appendChild(this.root)
  }

  /** Where the clip is right now, mid-flight included. */
  current(): DOMRect {
    return this.root.getBoundingClientRect()
  }

  private stop() {
    for (const animation of this.running) {
      // Holds the frame it reached, so the next leg starts from there.
      try {
        animation.commitStyles()
      } catch {
        // Not rendered (removed mid-flight): nothing to hold.
      }
      animation.cancel()
    }
    this.running = []
  }

  // A linear fade over [start, end] of the travel.
  private fade(el: HTMLElement, from: string, to: string, [start, end]: [number, number], duration: number) {
    this.play(el, [{ opacity: from }, { opacity: to }], { delay: duration * start, duration: duration * (end - start), easing: 'linear' })
  }

  private play(el: HTMLElement, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
    const animation = el.animate(keyframes, { fill: 'forwards', ...options })
    this.running.push(animation)
    return animation.finished.then(() => true, () => false)
  }

  /** Source to target, or straight onto it when `instant`. Resolves true on landing, false if interrupted. */
  open(target: MorphEnd, instant = false): Promise<boolean> {
    this.stop()
    const duration = instant ? 0 : this.timing.travel
    // Tinted boxes take their translucent greys from an ancestor rule; carry it over.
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
    void this.play(this.sourceCopy, [{ opacity: '1' }, { opacity: '0' }], instant ? {} : this.timing.out)
    void this.play(this.targetCopy, [{ opacity: '0' }, { opacity: '1' }], instant ? {} : this.timing.in)
    this.fade(this.fill, '1', '0', FILL_OUT, duration)
    return landed
  }

  /** The target settled somewhere else mid-flight (its content resized): land there instead. */
  retarget(rect: DOMRect) {
    const travel = this.travel
    if (!travel || !this.targetCopy || travel.animation.playState === 'idle') return
    travel.to = { ...travel.to, ...box(rect) }
    ;(travel.animation.effect as KeyframeEffect).setKeyframes([travel.from, travel.to])
    Object.assign(this.targetCopy.style, { width: `${rect.width}px`, height: `${rect.height}px` })
  }

  /** Back onto the source, from wherever the clip is. Resolves true on landing. */
  back(to: DOMRect): Promise<boolean> {
    const duration = this.timing.travel
    const from = this.current()
    // Mid-open the copies are part-faded: start each from where it is.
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
    if (this.targetCopy) void this.play(this.targetCopy, [{ opacity: targetAt }, { opacity: '0' }], this.timing.out)
    this.fade(this.fill, fillAt, '1', FILL_IN, duration)
    void this.play(this.sourceCopy, [{ opacity: sourceAt }, { opacity: '1' }], this.timing.in)
    return landed
  }

  remove() {
    for (const animation of this.running) animation.cancel()
    this.running = []
    this.root.remove()
  }
}
