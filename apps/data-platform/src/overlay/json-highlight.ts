/** Colour JSON for the code panels. */
import { escapeHTML } from './html'

/** One object on one line: `{ "type": "TOILET" }`. */
function inlineObject(
  obj: Record<string, unknown>,
  punct: (s: string) => string
): string {
  const body = Object.entries(obj)
    .map(([k, v]) =>
      `<span class="text-sky-300">"${escapeHTML(k)}"</span>`
      + punct(':') + ' ' + highlightJSON(v, 0))
    .join(punct(',') + ' ')
  return punct('{') + ' ' + body + ' ' + punct('}')
}

/** Colour a JSON value. Used by overlay/api-panel.ts. */
export function highlightJSON(value: unknown, indent = 0): string {
  const pad = '  '.repeat(indent)
  const padIn = '  '.repeat(indent + 1)
  const punct = (s: string): string => `<span class="text-white/35">${s}</span>`

  if (value === null) return `<span class="text-amber-200">null</span>`
  if (typeof value === 'number') return `<span class="text-amber-200">${value}</span>`
  if (typeof value === 'boolean') return `<span class="text-amber-200">${value}</span>`
  if (typeof value === 'string') {
    return `<span class="text-green-300">"${escapeHTML(value)}"</span>`
  }

  if (Array.isArray(value)) {
    if (value.length === 0) return punct('[]')
    /** Keep short arrays on one line. */
    const scalar = value.every(v => v === null || typeof v !== 'object')
    if (scalar && value.length <= 4) {
      return punct('[') + ' '
        + value.map(v => highlightJSON(v, indent)).join(punct(',') + ' ')
        + ' ' + punct(']')
    }
    /** One small object per line, to save height. */
    const smallObjects = value.every(
      v => v !== null && typeof v === 'object' && !Array.isArray(v)
        && Object.keys(v as object).length <= 3
        && Object.values(v as object).every(x => x === null || typeof x !== 'object')
    )
    if (smallObjects) {
      const items = value
        .map(v => padIn + inlineObject(v as Record<string, unknown>, punct))
        .join(punct(',') + '\n')
      return punct('[') + '\n' + items + '\n' + pad + punct(']')
    }
    const items = value
      .map(v => padIn + highlightJSON(v, indent + 1))
      .join(punct(',') + '\n')
    return punct('[') + '\n' + items + '\n' + pad + punct(']')
  }

  const entries = Object.entries(value as Record<string, unknown>)
  if (entries.length === 0) return punct('{}')
  const body = entries
    .map(
      ([k, v]) =>
        padIn
        + `<span class="text-sky-300">"${escapeHTML(k)}"</span>`
        + punct(':')
        + ' '
        + highlightJSON(v, indent + 1)
    )
    .join(punct(',') + '\n')
  return punct('{') + '\n' + body + '\n' + pad + punct('}')
}
