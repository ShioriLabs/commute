/** Departure board for the schedule beat, anchored to Manggarai. */
import type { FrameContext } from '../gl/renderer'
import type { Vec3 } from '../scene/network-scene'
import type { DepartureRow } from '../data/next-departures'
import { clamp } from './html'

type State =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'empty' }
  | { kind: 'ready', rows: DepartureRow[] }

export interface DeparturesFlyout {
  setVisible(v: boolean): void
  setState(s: State): void
  update(ctx: FrameContext): void
  dispose(): void
}

const OFFSET_X = 22 // px, up and right of the roundel
const OFFSET_Y = -12
/** Larger than the other edges; the copy plate sits right below on mobile. */
const EDGE_GAP_Y = 20

export function createDeparturesFlyout(
  root: HTMLElement,
  anchorWorld: Vec3,
  reduceMotion: boolean
): DeparturesFlyout {
  const card = document.createElement('div')
  // Match `.sign` in style.css.
  card.className
    = 'absolute left-0 top-0 w-[248px] overflow-hidden border border-line/70 '
      + 'bg-plate/95 shadow-xl shadow-black/40 backdrop-blur-sm will-change-transform'
  card.style.opacity = '0'
  card.style.transition = reduceMotion ? 'none' : 'opacity 220ms ease, transform 220ms ease'

  // Line from the roundel to the card.
  const connector = document.createElement('div')
  connector.className = 'absolute left-0 top-0 h-px origin-left bg-white/25'
  connector.style.opacity = '0'

  root.appendChild(connector)
  root.appendChild(card)

  let visible = false
  let state: State = { kind: 'loading' }
  // Place without a transition first, or it slides in.
  let placed = false

  function headerHTML(): string {
    return (
      `<div class="flex items-center gap-2 bg-plate px-3.5 py-2.5 text-white">`
      + `<span class="text-[10px] font-medium uppercase tracking-wider text-white/45">Next</span>`
      + `<span class="flex-1 truncate text-sm font-bold">Manggarai</span>`
      + `<span class="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-accent"></span>`
      + `</div>`
    )
  }

  function rowHTML(r: DepartureRow): string {
    const timeText = r.relative ?? r.time
    const emphasize = r.relative === 'Sekarang'
    const platform = r.platformCode
      ? `<span class="ml-2 shrink-0 bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-white/60">${r.platformCode}</span>`
      : ''
    return (
      `<div class="flex items-center gap-2.5 px-3.5 py-2.5">`
      + `<span class="h-2.5 w-2.5 shrink-0 rounded-full" style="background:${r.color}"></span>`
      + `<span class="min-w-0 flex-1 truncate text-[13px] font-medium text-white/85">${r.boundFor}</span>`
      + platform
      + `<span class="shrink-0 font-mono text-[12px] ${emphasize ? 'text-accent' : 'text-white/70'}">${timeText}</span>`
      + `</div>`
    )
  }

  function bodyHTML(): string {
    switch (state.kind) {
      case 'loading':
        return [0, 1, 2]
          .map(
            () =>
              `<div class="flex items-center gap-2.5 px-3.5 py-2.5">`
              + `<span class="h-2.5 w-2.5 shrink-0 rounded-full bg-white/15"></span>`
              + `<span class="h-3 flex-1 animate-pulse rounded bg-white/10"></span>`
              + `<span class="h-3 w-8 animate-pulse rounded bg-white/10"></span>`
              + `</div>`
          )
          .join('')
      case 'error':
        return `<div class="px-3.5 py-4 text-[12px] text-white/50">Gagal muat jadwal.</div>`
      case 'empty':
        return `<div class="px-3.5 py-4 text-[12px] text-white/50">Layanan berakhir.</div>`
      case 'ready':
        return `<div class="divide-y divide-line/50">${state.rows.map(rowHTML).join('')}</div>`
    }
  }

  function render(): void {
    card.innerHTML = headerHTML() + bodyHTML()
  }
  render()

  function setVisible(v: boolean): void {
    visible = v
  }

  function setState(s: State): void {
    state = s
    render()
  }

  function update(ctx: FrameContext): void {
    const p = ctx.project([anchorWorld.x, anchorWorld.y, anchorWorld.z], ctx.viewportW, ctx.viewportH)
    // project() gives (0,0) behind the camera or before it moves.
    const anchored = Number.isFinite(p.x) && Number.isFinite(p.y) && !(p.x === 0 && p.y === 0)
    const show = visible && p.visible && anchored && ctx.progress > 0.6
    if (!show) {
      card.style.opacity = '0'
      connector.style.opacity = '0'
      return
    }
    const x = Math.round(p.x)
    const y = Math.round(p.y)
    // Clamp into the frame; it can't fit beside its anchor on a phone.
    const w = card.offsetWidth || 248
    const h = card.offsetHeight || 140
    const cardX = clamp(x + OFFSET_X, 8, Math.max(8, ctx.viewportW - w - 8))
    // Stay clear of the copy plate below.
    const cardY = clamp(y + OFFSET_Y, 8, Math.max(8, ctx.viewportH - h - EDGE_GAP_Y))
    const cardTransform = `translate3d(${cardX}px, ${cardY}px, 0)`
    const connectorTransform = `translate3d(${x}px, ${y}px, 0)`

    if (!placed) {
      // Jump there first, then restore transitions, so it only fades.
      const cardEase = card.style.transition
      card.style.transition = 'none'
      card.style.transform = cardTransform
      connector.style.transform = connectorTransform
      void card.offsetWidth // force style flush before re-arming the transition
      card.style.transition = cardEase
      placed = true
    }

    card.style.opacity = '1'
    card.style.transform = cardTransform

    // Hidden when the card overlaps its anchor.
    const reach = cardX - x
    if (reach > 6) {
      connector.style.opacity = '0.5'
      connector.style.width = `${reach}px`
      connector.style.transform = connectorTransform
    } else {
      connector.style.opacity = '0'
    }
  }

  function dispose(): void {
    card.remove()
    connector.remove()
  }

  return { setVisible, setState, update, dispose }
}
