/** APCA contrast, and the least a text size and weight needs. Uses the README's Bronze levels. */

export type Rgb = [number, number, number]

const TRC = 2.4
const BLACK_THRESHOLD = 0.022
const BLACK_CLAMP = 1.414

function luminance([r, g, b]: Rgb): number {
  const y = 0.2126729 * (r / 255) ** TRC + 0.7151522 * (g / 255) ** TRC + 0.0721750 * (b / 255) ** TRC
  return y < BLACK_THRESHOLD ? y + (BLACK_THRESHOLD - y) ** BLACK_CLAMP : y
}

/** Positive for dark on light, negative for light on dark. */
export function apcaContrast(text: Rgb, background: Rgb): number {
  const yText = luminance(text)
  const yBackground = luminance(background)
  if (Math.abs(yBackground - yText) < 0.0005) return 0
  if (yBackground > yText) {
    const sapc = (yBackground ** 0.56 - yText ** 0.57) * 1.14
    return sapc < 0.1 ? 0 : (sapc - 0.027) * 100
  }
  const sapc = (yBackground ** 0.65 - yText ** 0.62) * 1.14
  return sapc > -0.1 ? 0 : (sapc + 0.027) * 100
}

/** The least |Lc| at this size (px) and weight. */
export function requiredLc(px: number, weight: number): number {
  if (px >= 36 || (px >= 24 && weight >= 700)) return 45
  if (px >= 24 || (px >= 21 && weight >= 500) || (px >= 18 && weight >= 600) || (px >= 16 && weight >= 700)) return 60
  if (px >= 15 || (px >= 14 && weight >= 700)) return 75
  return 90
}

/**
 * Runs in the page as text. Uses elementsFromPoint, so siblings behind count too. Gradients and
 * images give no colour.
 */
export const APCA_COLLECT = `() => {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const cache = new Map()
  const rgba = colour => {
    if (cache.has(colour)) return cache.get(colour)
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = '#000'
    ctx.fillStyle = colour
    ctx.fillRect(0, 0, 1, 1)
    const d = ctx.getImageData(0, 0, 1, 1).data
    const value = d[3] ? [d[0], d[1], d[2], d[3] / 255] : [0, 0, 0, 0]
    cache.set(colour, value)
    return value
  }
  const over = (top, bottom) => top.slice(0, 3).map((c, i) => c * top[3] + bottom[i] * (1 - top[3]))
  const opacityOf = element => {
    let opacity = 1
    for (let node = element; node; node = node.parentElement) opacity *= parseFloat(getComputedStyle(node).opacity)
    return opacity
  }
  const label = element => {
    const named = element.closest('[aria-label],[id],[data-morph]')
    const own = element.tagName.toLowerCase() + [...element.classList].slice(0, 2).map(c => '.' + c).join('')
    if (!named || named === element) return own
    const name = named.getAttribute('aria-label') ? '[aria-label="' + named.getAttribute('aria-label').slice(0, 40) + '"]'
      : named.id ? '#' + named.id : '[data-morph=' + named.dataset.morph + ']'
    return named.tagName.toLowerCase() + name + ' ' + own
  }

  const elements = new Set()
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.textContent.trim() && node.parentElement) elements.add(node.parentElement)
  }

  // First, with the page's own hit testing, to see what is covered.
  const hitStacks = new Map()
  for (const element of elements) {
    if (element.closest('script,style,noscript,svg,[data-dev-only]')) continue
    const box = element.getBoundingClientRect()
    if (box.width < 1 || box.height < 1) continue
    hitStacks.set(element, document.elementsFromPoint(box.left + box.width / 2, box.top + box.height / 2).includes(element))
  }
  // Then make every layer hittable, so a sheet's background counts.
  const override = document.createElement('style')
  override.textContent = '* { pointer-events: auto !important }'
  document.head.appendChild(override)

  const out = []
  let skipped = 0
  for (const element of elements) {
    if (element.closest('script,style,noscript,svg,[data-dev-only]')) continue
    const style = getComputedStyle(element)
    const box = element.getBoundingClientRect()
    if (style.visibility !== 'visible' || box.width < 1 || box.height < 1) continue
    const x = box.left + box.width / 2
    const y = box.top + box.height / 2
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue
    const opacity = opacityOf(element)
    if (opacity < 0.1) continue
    const stack = document.elementsFromPoint(x, y)
    const start = stack.indexOf(element)
    // Covered by something else.
    if (start < 0 || hitStacks.get(element) === false) {
      skipped++
      continue
    }
    const layers = []
    let reason = null
    for (const layer of stack.slice(start)) {
      const layerStyle = getComputedStyle(layer)
      const colour = rgba(layerStyle.backgroundColor)
      if (colour[3] > 0) {
        layers.push([...colour.slice(0, 3), colour[3] * opacityOf(layer)])
        if (colour[3] >= 1 && opacityOf(layer) >= 1) break
      }
      if (layerStyle.backgroundImage !== 'none') {
        reason = 'gradient or image behind text'
        break
      }
    }
    if (layers.length === 0 && reason) {
      out.push({ text: element.textContent.trim().slice(0, 40), where: label(element), reason })
      continue
    }
    let background = [255, 255, 255]
    for (const layer of layers.reverse()) background = over(layer, background)
    const colour = rgba(style.color)
    const text = over([...colour.slice(0, 3), colour[3] * opacity], background)
    out.push({
      text: element.textContent.trim().slice(0, 40),
      where: label(element),
      fg: text.map(Math.round),
      bg: background.map(Math.round),
      px: parseFloat(style.fontSize),
      weight: parseInt(style.fontWeight, 10),
      reason
    })
  }
  override.remove()
  return { samples: out, covered: skipped }
}`

export interface ApcaSample {
  text: string
  where: string
  fg?: Rgb
  bg?: Rgb
  px?: number
  weight?: number
  /** Set when there is a gradient or image behind. */
  reason: string | null
}
