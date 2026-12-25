import { EASE, SEARCH_TIMING } from './box-morph'

/*
 * Temukan's search bar growing into the Dari/Ke card, and back. React swaps the
 * two in one commit: `capture` reads the outgoing one just before, `play` runs
 * from it in the layout effect after. The live incoming element animates (its
 * input keeps the caret); only the outgoing one is a copy.
 *
 *   data-swap-host    the sticky header
 *   data-swap-stage   the box's slot in it
 *   data-swap-box     the box itself, one at a time
 *   data-swap-below   the content under the header
 *   data-swap-anchor  the piece of it that is there on both sides
 */

const { travel: TRAVEL_MS, in: IN, out: OUT } = SEARCH_TIMING
// Past this the content below is somewhere else entirely: it fades instead of flying.
const MAX_SHIFT = 320

interface Text { x: number, y: number, value: string }

interface Snapshot {
  rect: DOMRect
  radius: string
  fill: string
  text: Text | null
  copy: HTMLElement
  // What the outgoing pieces had reached, when this interrupts a morph.
  opacity: number
  hostBottom: number
  below: number | null
  anchor: number | null
  answer: boolean
}

const find = (scope: HTMLElement, name: string) => scope.querySelector<HTMLElement>(`[data-swap-${name}]`)
const top = (el: HTMLElement | null) => el?.getBoundingClientRect().top ?? null
const isAnswer = (box: HTMLElement) => box.hasAttribute('data-od-collapsible')
const borderOf = (box: HTMLElement) => isAnswer(box) ? box.firstElementChild as HTMLElement : box

// `rounded-full` computes to millions of px, which would stay an oval all the way: the radius it draws.
const radiusOf = (el: HTMLElement) => `${Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius), el.getBoundingClientRect().height / 2)}px`

// Where the box's typed text starts.
function textOf(box: HTMLElement): Text | null {
  const input = box instanceof HTMLInputElement ? box : box.querySelector('input')
  if (!input) return null
  const rect = input.getBoundingClientRect()
  return { x: rect.left + input.clientLeft + parseFloat(getComputedStyle(input).paddingLeft), y: rect.top + rect.height / 2, value: input.value }
}

// Everything that fades in or out: all but the text input, the box and its fill.
function piecesOf(box: HTMLElement, stage: HTMLElement): HTMLElement[] {
  const selector = '[data-od-rows] > * > :not(input), [data-od-rows] ~ *'
  if (!(box instanceof HTMLInputElement)) return [...box.querySelectorAll<HTMLElement>(selector)]
  const beside = [...stage.querySelectorAll<HTMLElement>('button')].filter(el => !el.closest('[data-swap-ghost]'))
  return [...[...box.parentElement!.children].filter(el => el !== box && !beside.includes(el as HTMLElement)) as HTMLElement[], ...beside]
}

export class SwapBoxMorph {
  private snapshot: Snapshot | null = null
  private running: Animation[] = []
  private frame: HTMLElement | null = null
  private ghost: HTMLElement | null = null
  private piece: HTMLElement | null = null

  capture(scope: HTMLElement): void {
    const host = find(scope, 'host')
    const stage = find(scope, 'stage')
    const box = stage && find(stage, 'box')
    if (!host || !stage || !box) return
    const shape = this.frame ?? box
    const outgoing = box instanceof HTMLInputElement ? stage.querySelector<HTMLElement>(':scope > :not([data-swap-frame], [data-swap-ghost])')! : box
    const outgoingRect = outgoing.getBoundingClientRect()
    const copy = outgoing.cloneNode(true) as HTMLElement
    for (const node of [copy, ...copy.querySelectorAll('[id]')]) node.removeAttribute('id')
    for (const node of [copy, ...copy.querySelectorAll('[data-swap-box]')]) node.removeAttribute('data-swap-box')
    Object.assign(copy.style, { position: 'absolute', margin: '0', width: `${outgoingRect.width}px`, height: `${outgoingRect.height}px` })
    this.snapshot = {
      rect: shape.getBoundingClientRect(),
      radius: radiusOf(this.frame ?? borderOf(box)),
      fill: getComputedStyle(borderOf(box)).backgroundColor,
      text: textOf(box),
      copy,
      opacity: this.piece ? parseFloat(getComputedStyle(this.piece).opacity) : 1,
      hostBottom: host.getBoundingClientRect().bottom,
      below: top(find(scope, 'below')),
      anchor: top(find(scope, 'anchor')),
      answer: isAnswer(box)
    }
  }

  play(scope: HTMLElement, reduced: boolean): void {
    const from = this.snapshot
    this.snapshot = null
    if (!from) return
    this.stop()
    const host = find(scope, 'host')
    const stage = find(scope, 'stage')
    const box = stage && find(stage, 'box')
    if (!host || !stage || !box) return
    if (reduced) {
      this.run(stage, [{ opacity: 0 }, { opacity: 1 }], { duration: IN.duration })
      return
    }
    // Already scrolled into the folded summary: there is no card to land on.
    if (parseFloat(host.style.getPropertyValue('--od-p')) > 0) return

    const closing = box instanceof HTMLInputElement
    const to = box.getBoundingClientRect()
    const origin = stage.getBoundingClientRect()
    const border = borderOf(box)
    const look = getComputedStyle(border)
    const radius = radiusOf(border)
    const at = (r: DOMRect) => ({ left: `${r.left - origin.left}px`, top: `${r.top - origin.top}px`, width: `${r.width}px`, height: `${r.height}px` })

    const frame = document.createElement('div')
    frame.setAttribute('aria-hidden', 'true')
    frame.dataset.swapFrame = ''
    Object.assign(frame.style, {
      position: 'absolute',
      boxSizing: 'border-box',
      overflow: 'hidden',
      pointerEvents: 'none',
      border: `${look.borderTopWidth} solid ${look.borderTopColor}`,
      ...at(to),
      borderRadius: radius
    })
    // Shrinking, the frame is bigger than the bar inside it, so it carries the fill.
    if (closing) frame.style.background = `linear-gradient(${look.backgroundColor}, ${look.backgroundColor}), var(--color-ground)`

    const ghost = from.copy
    ghost.dataset.swapGhost = ''
    ghost.setAttribute('aria-hidden', 'true')
    ghost.setAttribute('inert', '')
    ghost.style.pointerEvents = 'none'
    const ghostBox = closing ? borderOf(ghost) : ghost.querySelector('input')
    if (ghostBox) Object.assign(ghostBox.style, { borderColor: 'transparent', backgroundColor: 'transparent', clipPath: 'none', outline: 'none' })
    if (closing) {
      const edge = parseFloat(look.borderTopWidth)
      Object.assign(ghost.style, { left: `${-edge}px`, top: `${-edge}px` })
      frame.append(ghost)
      stage.prepend(frame)
    } else {
      Object.assign(ghost.style, { left: '0', top: '0' })
      stage.append(frame, ghost)
    }
    this.frame = frame
    this.ghost = ghost

    const travel: KeyframeAnimationOptions = { duration: TRAVEL_MS, easing: EASE }
    const landed = this.run(frame, [{ ...at(from.rect), borderRadius: from.radius }, { ...at(to), borderRadius: radius }], travel)
    // The frame draws the outline until it lands.
    this.run(border, [{ borderColor: 'transparent' }, { borderColor: 'transparent' }], { duration: TRAVEL_MS })
    if (closing) {
      this.run(box, [{ backgroundColor: 'transparent' }, { backgroundColor: 'transparent' }], { duration: TRAVEL_MS })
    } else {
      const inset = (r: DOMRect, round: string) => ({ clipPath: `inset(${r.top - to.top}px ${to.right - r.right}px ${to.bottom - r.bottom}px ${r.left - to.left}px round ${round})` })
      this.run(box, [inset(from.rect, from.radius), inset(to, radius)], travel)
      // The header's solid backdrop would cover the content still sliding out from under it.
      const grown = host.getBoundingClientRect().bottom - from.hostBottom
      if (grown > 0) this.run(host, [{ clipPath: `inset(0 0 ${grown}px 0)` }, { clipPath: 'inset(0)' }], travel)
    }

    const pieces = piecesOf(box, stage)
    this.piece = pieces[0] ?? null
    for (const piece of pieces) this.run(piece, [{ opacity: 0 }, {}], IN)
    this.run(ghost, [{ opacity: from.opacity }, { opacity: 0 }], { ...OUT, fill: 'forwards' })

    // Typed text slides over whole; two different hints cross while sliding.
    const input = closing ? box : box.querySelector('input')
    const text = textOf(box)
    const ghostInput = ghost.querySelector('input')
    // The armed row turns the ground colour as it takes focus.
    const row = closing ? null : input?.closest('label')
    if (row) this.run(row, [{ backgroundColor: from.fill }, {}], { duration: TRAVEL_MS })
    const paired = input && text && from.text && Math.abs(text.y - from.text.y) < 16
    if (paired) {
      const dx = from.text!.x - text.x
      const dy = from.text!.y - text.y
      this.run(input, [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], travel)
      if (ghostInput) this.run(ghostInput, [{ transform: 'none' }, { transform: `translate(${-dx}px, ${-dy}px)` }], travel)
    }
    if (paired && text.value && text.value === from.text!.value) {
      if (ghostInput) ghostInput.style.visibility = 'hidden'
    } else if (input) {
      this.run(input, [{ opacity: 0 }, {}], IN)
    }

    this.playBelow(scope, from, from.answer || isAnswer(box), travel)
    void landed.finished.then(() => this.clear(frame, ghost), () => {})
  }

  private playBelow(scope: HTMLElement, from: Snapshot, answer: boolean, travel: KeyframeAnimationOptions) {
    const below = find(scope, 'below')
    if (!below) return
    const anchor = find(below, 'anchor')
    const shared = !answer && from.anchor !== null && anchor
    const [was, is] = shared ? [from.anchor, top(anchor)] : [from.below, top(below)]
    const shift = was !== null && is !== null ? was - is : 0
    const far = Math.abs(shift) > MAX_SHIFT
    if (shift && !far) this.run(below, [{ transform: `translateY(${shift}px)` }, { transform: 'none' }], travel)
    if (answer || far) this.run(below, [{ opacity: 0 }, {}], IN)
    else if (shared) {
      for (const child of below.children) if (child !== anchor) this.run(child, [{ opacity: 0 }, {}], IN)
    }
  }

  private run(el: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions): Animation {
    const animation = el.animate(keyframes, { fill: 'backwards', ...options })
    // Cancelling rejects `finished`; nobody is waiting on most of these.
    animation.finished.catch(() => {})
    this.running.push(animation)
    return animation
  }

  private clear(frame: HTMLElement, ghost: HTMLElement) {
    frame.remove()
    ghost.remove()
    if (this.frame !== frame) return
    this.frame = null
    this.ghost = null
    this.piece = null
  }

  stop(): void {
    for (const animation of this.running) animation.cancel()
    this.running = []
    if (this.frame && this.ghost) this.clear(this.frame, this.ghost)
  }
}
