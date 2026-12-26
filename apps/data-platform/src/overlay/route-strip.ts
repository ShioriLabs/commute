/** The rute beat's journey: legs, walk and totals. Docked into the page below md:. */
import type { FrameContext } from '../gl/renderer'
import type { Vec3 } from '../scene/network-scene'
import type { FareResult, FareLeg } from '../data/network-types'
import { lineCodeOf } from '../data/network-types'
import { clamp, escapeHTML } from './html'

type State
  = | { kind: 'loading' }
    | { kind: 'error' }
    | { kind: 'ready', route: FareResult }

export interface RouteStrip {
  setVisible(v: boolean): void
  setState(s: State): void
  update(ctx: FrameContext): void
  dispose(): void
}

const FLOAT_CLASS
  = 'absolute left-0 top-0 w-[260px] overflow-hidden border border-line/70 '
    + 'bg-plate/95 shadow-xl shadow-black/40 backdrop-blur-sm will-change-transform'
const DOCK_CLASS = 'w-full overflow-hidden border border-line bg-plate'

/** Centred in the open half, not on its anchor; the line does the pointing. 0.72 stays clear of the edge. */
const HALF_CENTRE_X = 0.72
/** High up, or it covers the Cikoko corner. */
const HALF_CENTRE_Y = 0.24
const TOP_GUTTER = 64 // sticky header

function rupiah(n: number): string {
  return `Rp${n.toLocaleString('id-ID')}`
}

/** 7263 to "7,3 km", 600 to "600 m". */
function distance(m: number): string {
  if (m < 1000) return `${m} m`
  return `${(m / 1000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} km`
}

/** Drop the sponsor, as in fare-tag.ts. */
function shortName(name: string): string {
  return name
    .replace(/\s+(Bank\s+\w+|BNI|BCA|Mandiri|Indomaret|Mastercard|TUKU|Astra|Bank Syariah Indonesia|Bank DKI)\b.*$/i, '')
    .trim()
}

function rideHTML(leg: Extract<FareLeg, { type: 'RIDE' }>): string {
  const stops = leg.stationCount > 0 ? `${leg.stationCount} stasiun` : ''
  return (
    `<li class="flex gap-2.5">`
    + `<span class="mt-1 h-2 w-2 shrink-0 rounded-full bg-white/40"></span>`
    + `<span class="min-w-0">`
    + `<span class="block text-[12px] font-semibold leading-tight text-white/90">${escapeHTML(shortName(leg.from.name))} <span class="text-white/30">&rarr;</span> ${escapeHTML(shortName(leg.to.name))}</span>`
    + `<span class="block font-mono text-[10px] uppercase tracking-wider text-white/45">`
    + `${escapeHTML(lineCodeOf(leg.line))}${stops ? ` &middot; ${stops}` : ''}`
    + `</span>`
    + `</span>`
    + `</li>`
  )
}

/** The walk, styled as a break: on the map the two rides touch. */
function walkHTML(leg: Extract<FareLeg, { type: 'TRANSFER' }>): string {
  const paid = typeof leg.fare === 'number' && leg.fare > 0
    ? ` &middot; ${rupiah(leg.fare)}`
    : ''
  return (
    `<li class="flex gap-2.5">`
    + `<span class="mt-1 flex h-2 w-2 shrink-0 items-center justify-center">`
    + `<span class="h-2 w-px bg-white/25"></span>`
    + `</span>`
    + `<span class="min-w-0">`
    + `<span class="block font-mono text-[10px] uppercase tracking-wider text-white/55">`
    + `Jalan kaki ${distance(leg.distanceM)}${paid}`
    + `</span>`
    + `<span class="block text-[11px] leading-tight text-white/40">${escapeHTML(shortName(leg.from.name))} ke ${escapeHTML(shortName(leg.to.name))}</span>`
    + `</span>`
    + `</li>`
  )
}

export function createRouteStrip(
  root: HTMLElement,
  dock: HTMLElement | null,
  anchorWorld: Vec3,
  reduceMotion: boolean
): RouteStrip {
  const card = document.createElement('div')
  card.className = FLOAT_CLASS
  card.style.opacity = '0'
  card.style.transition = reduceMotion ? 'none' : 'opacity 220ms ease, transform 220ms ease'

  const connector = document.createElement('div')
  connector.className = 'absolute left-0 top-0 h-px origin-left bg-white/25'
  connector.style.opacity = '0'

  root.appendChild(connector)

  let visible = false
  let state: State = { kind: 'loading' }
  // Place without a transition first, or it slides in.
  let placed = false
  let docked = window.innerWidth < 768 && dock !== null

  function mount(toDock: boolean): void {
    if (toDock && dock) {
      card.className = DOCK_CLASS
      card.style.transform = ''
      card.style.opacity = '1'
      card.style.transition = 'none'
      connector.style.opacity = '0'
      dock.appendChild(card)
    } else {
      card.className = FLOAT_CLASS
      card.style.opacity = '0'
      card.style.transition = reduceMotion ? 'none' : 'opacity 220ms ease, transform 220ms ease'
      placed = false
      root.appendChild(card)
    }
  }

  function bodyHTML(): string {
    if (state.kind === 'loading') {
      return (
        `<div class="px-3.5 py-3">`
        + `<div class="mb-3 h-2.5 w-28 animate-pulse rounded bg-white/10"></div>`
        + [0, 1, 2]
          .map(i => `<div class="mb-2.5 h-3 animate-pulse rounded bg-white/10" style="width:${88 - i * 14}%"></div>`)
          .join('')
          + `</div>`
      )
    }
    if (state.kind === 'error') {
      return `<div class="px-3.5 py-4 text-[12px] text-white/50">Gagal muat rute.</div>`
    }

    const r = state.route
    const legs = r.legs
      .map(leg => (leg.type === 'RIDE' ? rideHTML(leg) : walkHTML(leg)))
      .join('')

    return (
      `<div class="px-3.5 py-3">`
      + `<p class="mb-2.5 font-mono text-[10px] uppercase tracking-wider text-white/45">`
      + `${escapeHTML(shortName(r.from.name))} <span class="text-white/30">&rarr;</span> ${escapeHTML(shortName(r.to.name))}`
      + `</p>`
      + `<ul class="mb-3 flex flex-col gap-2.5">${legs}</ul>`
      + `<div class="flex items-baseline gap-2 border-t border-line/70 pt-2.5">`
      + `<span class="text-[20px] font-extrabold leading-none tracking-tight text-white">${r.totalFare === null ? '&mdash;' : rupiah(r.totalFare)}</span>`
      + `<span class="font-mono text-[10px] uppercase tracking-wider text-white/45">`
      + `${distance(r.totalDistanceM)} &middot; ${r.transferCount} transfer`
      + `</span>`
      + `</div>`
      + `</div>`
    )
  }

  function render(): void {
    card.innerHTML = bodyHTML()
  }
  render()
  mount(docked)

  function setVisible(v: boolean): void {
    visible = v
  }

  function setState(s: State): void {
    state = s
    render()
  }

  function update(ctx: FrameContext): void {
    const nowDocked = ctx.viewportW < 768 && dock !== null
    if (nowDocked !== docked) {
      docked = nowDocked
      mount(docked)
    }
    // Docked: ordinary page content.
    if (docked) return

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
    const w = card.offsetWidth || 260
    const h = card.offsetHeight || 200
    // Level with the copy plate opposite.
    const cardX = clamp(Math.round(ctx.viewportW * HALF_CENTRE_X - w / 2), 8, ctx.viewportW - w - 8)
    const cardY = clamp(Math.round(ctx.viewportH * HALF_CENTRE_Y - h / 2), TOP_GUTTER, ctx.viewportH - h - 8)
    const cardTransform = `translate3d(${cardX}px, ${cardY}px, 0)`
    // Run the line from the edge facing the anchor, rotated about its left end.
    const originX = x >= cardX + w / 2 ? cardX + w : cardX
    const originY = cardY + h / 2
    const dx = x - originX
    const dy = y - originY
    const reach = Math.hypot(dx, dy)
    const angle = Math.atan2(dy, dx)
    const connectorTransform
      = `translate3d(${originX}px, ${originY}px, 0) rotate(${angle}rad)`

    if (!placed) {
      const ease = card.style.transition
      card.style.transition = 'none'
      card.style.transform = cardTransform
      connector.style.transform = connectorTransform
      void card.offsetWidth // flush before re-arming the transition
      card.style.transition = ease
      placed = true
    }

    card.style.opacity = '1'
    card.style.transform = cardTransform

    // Hide only when nearly touching. Never test `dx > 0`; the anchor may be on the left.
    if (reach > 12) {
      connector.style.opacity = '0.5'
      connector.style.width = `${Math.round(reach)}px`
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
