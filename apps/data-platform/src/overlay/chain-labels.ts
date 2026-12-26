/** Code labels for the topology beat's four stations. Never label more; it buries the map. */
import type { FrameContext } from '../gl/renderer'
import type { Vec3 } from '../scene/network-scene'
import { clamp } from './html'

export interface ChainLabels {
  setVisible(v: boolean): void
  update(ctx: FrameContext): void
  dispose(): void
}

export interface ChainLabelAnchor {
  /** E.g. "MRI". */
  code: string
  world: Vec3
}

/** Above the roundel; the chain runs diagonally to the right. */
const OFFSET_Y = -22
/** Below the dot, when two plates would collide. */
const BELOW_Y = 14
const COLLIDE_PX = 46
/** Keep clear of the sticky header. Same value as route-strip.ts. */
const TOP_GUTTER = 64

export function createChainLabels(
  root: HTMLElement,
  anchors: readonly ChainLabelAnchor[],
  reduceMotion: boolean
): ChainLabels {
  const els = anchors.map((a) => {
    const el = document.createElement('div')
    el.className
      = 'absolute left-0 top-0 border border-line/70 bg-plate/90 px-1.5 py-0.5 '
        + 'font-mono text-[10px] font-medium uppercase tracking-wider text-white/75 '
        + 'backdrop-blur-sm will-change-transform'
    el.textContent = a.code
    el.style.opacity = '0'
    el.style.transition = reduceMotion ? 'none' : 'opacity 200ms ease'
    root.appendChild(el)
    return el
  })

  let visible = false
  // Place without a transition first, or it slides in.
  let placed = false

  function setVisible(v: boolean): void {
    visible = v
  }

  function update(ctx: FrameContext): void {
    if (!visible) {
      for (const el of els) el.style.opacity = '0'
      return
    }

    // The previous plate, to detect collisions.
    let prev: { x: number, y: number } | null = null

    anchors.forEach((a, i) => {
      const el = els[i]!
      const p = ctx.project([a.world.x, a.world.y, a.world.z], ctx.viewportW, ctx.viewportH)
      // project() gives (0,0) behind the camera or before it moves.
      const anchored = Number.isFinite(p.x) && Number.isFinite(p.y) && !(p.x === 0 && p.y === 0)
      if (!p.visible || !anchored || ctx.progress <= 0.6) {
        el.style.opacity = '0'
        return
      }
      // offsetWidth is 0 until the first layout.
      const halfW = el.offsetWidth / 2
      // Drop below when it would land on its neighbour.
      const near = prev !== null
        && Math.abs(p.x - prev.x) < COLLIDE_PX
        && Math.abs(p.y - prev.y) < COLLIDE_PX
      const dy = near ? BELOW_Y : OFFSET_Y
      prev = { x: p.x, y: p.y }
      // Clamp, never hide: a missing label looks like missing data.
      const h = el.offsetHeight || 18
      const lx = clamp(Math.round(p.x - halfW), 4, Math.max(4, ctx.viewportW - el.offsetWidth - 4))
      // The header covers the top.
      const ly = clamp(Math.round(p.y) + dy, TOP_GUTTER, Math.max(TOP_GUTTER, ctx.viewportH - h - 4))
      const t = `translate3d(${lx}px, ${ly}px, 0)`
      if (!placed) {
        const ease = el.style.transition
        el.style.transition = 'none'
        el.style.transform = t
        void el.offsetWidth
        el.style.transition = ease
      }
      el.style.transform = t
      el.style.opacity = '1'
    })
    if (!placed) placed = true
  }

  function dispose(): void {
    for (const el of els) el.remove()
  }

  return { setVisible, update, dispose }
}
