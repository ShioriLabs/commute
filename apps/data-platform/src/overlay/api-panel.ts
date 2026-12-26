/** The API beat's panel: Rasuna Said's raw JSON, anchored to its roundel. */
import type { FrameContext } from '../gl/renderer'
import type { Vec3 } from '../scene/network-scene'
import type { StationDetail } from '../data/network-types'
import { STATION_CODE, STATION_OPERATOR } from '../data/network-api'
import { highlightJSON } from './json-highlight'
import { clamp } from './html'

type State
  = | { kind: 'loading' }
    | { kind: 'error' }
    | { kind: 'ready', station: StationDetail }

export interface APIPanel {
  setVisible(v: boolean): void
  setState(s: State): void
  update(ctx: FrameContext): void
  dispose(): void
}

/** Right of the anchor, so the roundel stays visible. */
const OFFSET_X = 34
const OFFSET_Y = -28

/** Shown when the fetch fails. A real response, cut as shownFields() cuts it. */
const FALLBACK = {
  status: 200,
  data: {
    id: 'LRTJBDB-RAS',
    name: 'Rasuna Said',
    code: 'RAS',
    region: 'Jabodetabek',
    operator: { code: 'LRTJBDB', name: 'LRT Jabodebek' },
    timetableSynced: 1,
    amenities: [
      { type: 'TOILET' },
      { type: 'TOILET_ACCESSIBLE' },
      { type: 'CHARGING_STATION' }
    ],
    latitude: -6.2215,
    longitude: 106.8321,
    lines: [
      { name: 'Lin Bekasi', colorCode: '#006838', lineCode: 'BK' },
      { name: 'Lin Cibubur', colorCode: '#21409A', lineCode: 'CB' }
    ]
  }
}

/** Drop fields, never reshape them. The rest runs off the bottom behind the fade. */
function shownFields(s: StationDetail): unknown {
  return {
    status: 200,
    data: {
      id: s.id,
      name: s.name,
      officialName: s.officialName,
      code: s.code,
      operator: s.operator,
      amenities: s.amenities.map(a => ({ type: a.type })),
      latitude: s.latitude,
      longitude: s.longitude,
      lines: s.lines
    }
  }
}

/** Keep `overflow-hidden` and no bottom border, so the payload fades out. */
const FLOAT_CLASS
  = 'absolute left-0 top-0 w-[320px] overflow-hidden border border-b-0 border-line/70 '
    + 'bg-plate/95 shadow-xl shadow-black/40 backdrop-blur-sm will-change-transform'

const DOCK_CLASS
  = 'w-full overflow-hidden border border-b-0 border-line bg-plate'

/** Must leave a few lines inside the fade. */
const FLOAT_BODY_H = 400
const DOCK_BODY_H = 340

/** Fade in the panel's own colour. Stop at 0.95 to match `bg-plate/95`. */
const FADE_CLASS = 'pointer-events-none absolute inset-x-0 bottom-0 h-28'
const FADE_FLOAT_STYLE
  = 'background:linear-gradient(180deg,rgba(10,12,17,0) 0%,rgba(10,12,17,0.7) 50%,rgba(10,12,17,0.95) 100%)'
const FADE_DOCK_STYLE
  = 'background:linear-gradient(180deg,rgba(10,12,17,0) 0%,rgba(10,12,17,0.75) 50%,rgba(10,12,17,1) 100%)'

export function createAPIPanel(
  root: HTMLElement,
  // In-flow slot below md:.
  dock: HTMLElement | null,
  anchorWorld: Vec3,
  reduceMotion: boolean
): APIPanel {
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
  // No room to anchor below md:, so put it in the page.
  let docked = window.innerWidth < 768

  /** Move between the overlay and the page. Re-render; the heights differ. */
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
      placed = false // place without a transition next time
      root.appendChild(card)
    }
    render()
  }

  /** Keep outside the clipped box, or it is lost first. */
  function endpointHTML(path: string): string {
    return `<p class="px-4 pb-3 pt-4 font-mono text-xs text-white/45">GET ${path}</p>`
  }

  /** The clipped, faded box. */
  function payloadHTML(inner: string, tall: boolean): string {
    const h = tall ? DOCK_BODY_H : FLOAT_BODY_H
    const fadeStyle = tall ? FADE_DOCK_STYLE : FADE_FLOAT_STYLE
    // `w-0 min-w-full` stops the <pre> from widening the page.
    return (
      `<div class="relative w-0 min-w-full overflow-hidden" style="height:${h}px">`
      + `<div class="px-4 pb-4">${inner}</div>`
      + `<div class="${FADE_CLASS}" style="${fadeStyle}"></div>`
      + `</div>`
    )
  }

  function bodyHTML(): string {
    if (state.kind === 'loading') {
      return (
        endpointHTML(`/stations/${STATION_OPERATOR}/${STATION_CODE}`)
        + payloadHTML(
          `<div class="flex flex-col gap-2">`
          + [0, 1, 2, 3, 4, 5]
            .map(i => `<div class="h-3 animate-pulse rounded bg-white/10" style="width:${90 - i * 9}%"></div>`)
            .join('')
            + `</div>`,
          docked
        )
      )
    }

    const value = state.kind === 'ready' ? shownFields(state.station) : FALLBACK
    const path = `/stations/${STATION_OPERATOR}/${STATION_CODE}`

    return (
      endpointHTML(path)
      // Never wrap; let long lines clip.
      + payloadHTML(
        `<pre class="whitespace-pre font-mono text-[12px] leading-relaxed text-white/85">`
        + highlightJSON(value)
        + `</pre>`,
        docked
      )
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
    // Runs every frame, so no resize listener is needed.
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
    const w = card.offsetWidth || 320
    const h = card.offsetHeight || 240
    // Prefer the right; the plate is on the left.
    const cardX = clamp(x + OFFSET_X, 8, ctx.viewportW - w - 8)
    const cardY = clamp(y + OFFSET_Y, 8, ctx.viewportH - h - 8)
    const cardTransform = `translate3d(${cardX}px, ${cardY}px, 0)`
    const connectorTransform = `translate3d(${x}px, ${y}px, 0)`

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

    // From the roundel to the panel. Hidden when they overlap.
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
