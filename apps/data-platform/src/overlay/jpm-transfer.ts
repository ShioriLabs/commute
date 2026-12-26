/** The jpm beat's overlay: a plate at each end, and the transfer leg the API returns. */
import type { FrameContext } from '../gl/renderer'
import type { Vec3 } from '../scene/network-scene'
import { highlightJSON } from './json-highlight'
import { clamp } from './html'

export interface JpmTransfer {
  setVisible(v: boolean): void
  update(ctx: FrameContext): void
  dispose(): void
}

/** A real leg from routes/fares.ts, hard-coded. Keep in step with SURCHARGED_CORRIDORS[0]. */
const LEG = {
  type: 'TRANSFER',
  from: { id: 'KCI-SUD', name: 'Sudirman' },
  to: { id: 'LRTJBDB-DKA', name: 'Dukuh Atas' },
  distanceM: 140,
  fare: 1,
  corridorLabel: 'Transit berbayar via Peron Sudirman'
}

/** Lift above the span's middle, or the panel covers what it describes. */
const SPAN_LIFT = 18

/** Above the dot; the KCI end goes below, or it clips. */
const LABEL_ABOVE = -20
const LABEL_BELOW = 12
/** As in chain-labels.ts. */
const TOP_GUTTER = 64

/** Push labels clear of the copy column. Overlays paint under it. */
const COPY_COL_PAD = 16

const PANEL_CLASS
  = 'absolute left-0 top-0 w-[21rem] overflow-hidden border border-line '
    + 'bg-plate/95 font-mono text-[11px] leading-relaxed backdrop-blur-sm '
    + 'will-change-transform'

/** Stronger than the chain codes; these sit on thousands of dots. */
const LABEL_CLASS
  = 'absolute left-0 top-0 border border-line bg-plate px-1.5 py-0.5 '
    + 'font-mono text-[10px] font-medium uppercase tracking-wider text-white/90 '
    + 'will-change-transform'

export function createJpmTransfer(
  root: HTMLElement,
  // In-flow slot below md:.
  dock: HTMLElement | null,
  // The span's midpoint.
  spanWorld: Vec3,
  ends: { lrt: Vec3, kci: Vec3 },
  reduceMotion: boolean
): JpmTransfer {
  const card = document.createElement('div')
  card.className = PANEL_CLASS
  card.innerHTML
    = '<div class="border-b border-line/70 px-3 py-1.5 text-[10px] uppercase '
      + 'tracking-wider text-white/35">Leg dari /fares</div>'
      // Wrap, since a clipped label looks broken.
      + `<pre class="w-0 min-w-full whitespace-pre-wrap break-words px-3 py-2">${highlightJSON(LEG)}</pre>`
  card.style.opacity = '0'
  card.style.transition = reduceMotion ? 'none' : 'opacity 220ms ease'

  /** The LRT end sits high, the KCI end low. */
  const labels = (['lrt', 'kci'] as const).map((k) => {
    const el = document.createElement('div')
    el.className = LABEL_CLASS
    el.textContent = k === 'lrt' ? 'LRTJBDB-DKA' : 'KCI-SUD'
    el.style.opacity = '0'
    el.style.transition = reduceMotion ? 'none' : 'opacity 200ms ease'
    root.appendChild(el)
    return { key: k, el }
  })

  let visible = false
  // Place without a transition first, or it slides in.
  let placed = false
  let docked = window.innerWidth < 768 && dock !== null

  // Read live; the plate is sticky. Look it up from #jpm, since the dock also has data-beat.
  const signEl = document.querySelector<HTMLElement>('#jpm .sign')
  function signRect(): DOMRect | null {
    if (!signEl || docked) return null
    return signEl.getBoundingClientRect()
  }

  /** Below md:, the panel joins the page. The plates stay on the map. */
  function mount(toDock: boolean): void {
    if (toDock && dock) {
      card.className
        = 'w-full overflow-hidden border border-line bg-plate font-mono '
          + 'text-[11px] leading-relaxed'
      card.style.transform = ''
      card.style.transition = 'none'
      card.style.opacity = '1'
      dock.appendChild(card)
    } else {
      card.className = PANEL_CLASS
      card.style.transition = reduceMotion ? 'none' : 'opacity 220ms ease'
      root.appendChild(card)
      placed = false
    }
  }
  mount(docked)

  function setVisible(v: boolean): void {
    visible = v
  }

  function update(ctx: FrameContext): void {
    // Runs every frame, so no resize listener is needed.
    const nowDocked = ctx.viewportW < 768 && dock !== null
    if (nowDocked !== docked) {
      docked = nowDocked
      mount(docked)
    }

    // The end plates, in both layouts.
    for (const { key, el } of labels) {
      const w = key === 'lrt' ? ends.lrt : ends.kci
      const p = ctx.project([w.x, w.y, w.z], ctx.viewportW, ctx.viewportH)
      // project() gives (0,0) behind the camera or before it moves.
      const ok = Number.isFinite(p.x) && Number.isFinite(p.y) && !(p.x === 0 && p.y === 0)
      if (!visible || !p.visible || !ok || ctx.progress <= 0.6) {
        el.style.opacity = '0'
        continue
      }
      const halfW = el.offsetWidth / 2
      const h = el.offsetHeight || 18
      const dy = key === 'kci' ? LABEL_BELOW : LABEL_ABOVE
      let lx = clamp(Math.round(p.x - halfW), 4, Math.max(4, ctx.viewportW - el.offsetWidth - 4))
      const ly = clamp(Math.round(p.y) + dy, TOP_GUTTER, Math.max(TOP_GUTTER, ctx.viewportH - h - 4))
      // Push sideways only, so the label stays by its dot.
      const sign = signRect()
      if (sign && ly + h > sign.top && ly < sign.bottom && lx < sign.right) {
        lx = Math.min(
          Math.round(sign.right + COPY_COL_PAD),
          Math.max(4, ctx.viewportW - el.offsetWidth - 4)
        )
      }
      el.style.transform = `translate3d(${lx}px, ${ly}px, 0)`
      el.style.opacity = '1'
    }

    // Docked: ordinary page content.
    if (docked) return

    const p = ctx.project(
      [spanWorld.x, spanWorld.y, spanWorld.z], ctx.viewportW, ctx.viewportH
    )
    const anchored = Number.isFinite(p.x) && Number.isFinite(p.y) && !(p.x === 0 && p.y === 0)
    if (!visible || !p.visible || !anchored || ctx.progress <= 0.6) {
      card.style.opacity = '0'
      return
    }

    const w = card.offsetWidth || 336
    const h = card.offsetHeight || 200
    // Centred, but above the span. Clamp left to the copy plate.
    const sign = signRect()
    const leftBound = sign ? Math.round(sign.right + COPY_COL_PAD) : 8
    const cardX = clamp(
      Math.round(p.x - w / 2), leftBound, Math.max(leftBound, ctx.viewportW - w - 8)
    )
    const cardY = clamp(
      Math.round(p.y) - h - SPAN_LIFT, TOP_GUTTER, Math.max(TOP_GUTTER, ctx.viewportH - h - 8)
    )
    const t = `translate3d(${cardX}px, ${cardY}px, 0)`
    if (!placed) {
      const ease = card.style.transition
      card.style.transition = 'none'
      card.style.transform = t
      void card.offsetWidth // flush before re-arming the transition
      card.style.transition = ease
      placed = true
    }
    card.style.transform = t
    card.style.opacity = '1'
  }

  function dispose(): void {
    card.remove()
    for (const { el } of labels) el.remove()
  }

  return { setVisible, update, dispose }
}
