import { WORDMARK_CELLS, WORDMARK_SIZE } from './wordmark'

// The dot lattice in 2D canvas, on purpose: it needs no camera, and WebGL would add 29 KB. Keep the
// look in step with scene/network-scene.ts and gl/shaders.ts.

/** Brighter than the homepage's field, which would look empty here. */
const FIELD_COLOR = '#2b3040'
const LOGO_COLOR = [0xf5, 0x58, 0x75] as const // color-accent
const FIELD_RGB = [0x2b, 0x30, 0x40] as const

/** In CSS px. */
const CELL_PX = 15
const DOT_RADIUS = 1.4
const LOGO_RADIUS_SCALE = 2.1

/** Matches gl/renderer.ts. */
const MAX_DPR = 2

/** Long enough for the damping to settle. */
const REVEAL_MS = 900

export type FieldMode = 'masthead' | 'wordmark'

export interface DotField {
  /** Start or resume the reveal. */
  start(): void
  /** Stop the loop. Safe to call twice. */
  stop(): void
  /** Paint the finished state once. */
  paintStatic(): void
  dispose(): void
}

/** Match how gl/renderer.ts damps `logoMix`. */
const TIME_CONSTANT_MS = 200
const ease = (t: number): number => 1 - Math.exp((-t * REVEAL_MS) / TIME_CONSTANT_MS)

export function createDotField(canvas: HTMLCanvasElement, mode: FieldMode): DotField | null {
  // Null when canvas is off. The page works without it.
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  let raf = 0
  let startedAt = 0
  // For redrawing on resize.
  let progress = 0
  let width = 0
  let height = 0
  let cell = CELL_PX
  // Cells the wordmark covers.
  let logoCells = new Set<string>()

  function layout(): void {
    const rect = canvas.getBoundingClientRect()
    width = rect.width
    height = rect.height
    if (width <= 0 || height <= 0) return

    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR)
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0)

    // Fit the wordmark to the width, at most CELL_PX.
    cell = CELL_PX
    if (mode === 'wordmark') {
      const usable = width * (width < 640 ? 0.92 : 0.72)
      cell = Math.min(CELL_PX, usable / WORDMARK_SIZE.cols)
    }

    logoCells = new Set()
    if (mode !== 'wordmark') return

    // Centre it, a little high to clear the attribution.
    const cols = Math.ceil(width / cell)
    const rows = Math.ceil(height / cell)
    const left = Math.round((cols - WORDMARK_SIZE.cols) / 2)
    const top = Math.round(rows / 2 - WORDMARK_SIZE.rows / 2) - 2
    for (const [c, r] of WORDMARK_CELLS) {
      logoCells.add(`${left + c},${top + r}`)
    }
  }

  function paint(at: number): void {
    progress = at
    if (width <= 0 || height <= 0) return
    ctx!.clearRect(0, 0, width, height)

    const cols = Math.ceil(width / cell)
    const rows = Math.ceil(height / cell)
    const scale = cell / CELL_PX
    const baseRadius = DOT_RADIUS * Math.min(1, Math.max(0.55, scale))

    // Draw the field as one path. Skip it for 'wordmark', or two grids overlap.
    if (mode === 'masthead') {
      ctx!.fillStyle = FIELD_COLOR
      ctx!.beginPath()
      for (let col = 0; col <= cols; col++) {
        for (let row = 0; row <= rows; row++) {
          if (logoCells.has(`${col},${row}`)) continue
          const x = col * cell + cell / 2
          const y = row * cell + cell / 2
          ctx!.moveTo(x + baseRadius, y)
          ctx!.arc(x, y, baseRadius, 0, Math.PI * 2)
        }
      }
      ctx!.fill()
    }

    if (!logoCells.size) return

    // One mix for every cell, as on the homepage. A stagger would wipe like a progress bar.
    const mix = ease(at)
    if (mix <= 0) return

    const radius = baseRadius * (1 + (LOGO_RADIUS_SCALE - 1) * mix)
    const r = Math.round(FIELD_RGB[0] + (LOGO_COLOR[0] - FIELD_RGB[0]) * mix)
    const g = Math.round(FIELD_RGB[1] + (LOGO_COLOR[1] - FIELD_RGB[1]) * mix)
    const b = Math.round(FIELD_RGB[2] + (LOGO_COLOR[2] - FIELD_RGB[2]) * mix)

    // One path, one fill.
    ctx!.fillStyle = `rgb(${r},${g},${b})`
    ctx!.beginPath()
    for (const key of logoCells) {
      const parts = key.split(',')
      const col = Number(parts[0])
      const row = Number(parts[1])
      const x = col * cell + cell / 2
      const y = row * cell + cell / 2
      ctx!.moveTo(x + radius, y)
      ctx!.arc(x, y, radius, 0, Math.PI * 2)
    }
    ctx!.fill()
  }

  function frame(now: number): void {
    if (!startedAt) startedAt = now
    const at = Math.min(1, (now - startedAt) / REVEAL_MS)
    paint(at)
    // Stop the loop once settled.
    if (at < 1 && logoCells.size) raf = requestAnimationFrame(frame)
    else raf = 0
  }

  /** Redraw at the current progress. Ignore height changes on the masthead: phones resize on every scroll. */
  const onResize = (): void => {
    const rect = canvas.getBoundingClientRect()
    const widthChanged = Math.round(rect.width) !== Math.round(width)
    if (!widthChanged && mode !== 'wordmark') return
    layout()
    paint(progress)
  }

  layout()
  window.addEventListener('resize', onResize)

  return {
    start(): void {
      if (raf) return
      layout()
      startedAt = 0
      raf = requestAnimationFrame(frame)
    },
    stop(): void {
      if (raf) cancelAnimationFrame(raf)
      raf = 0
    },
    paintStatic(): void {
      layout()
      startedAt = 1
      paint(1)
    },
    dispose(): void {
      if (raf) cancelAnimationFrame(raf)
      raf = 0
      window.removeEventListener('resize', onResize)
    }
  }
}
