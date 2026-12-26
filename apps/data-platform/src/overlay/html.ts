/** Helpers for overlays that build markup as strings. */

/** Escape text for an innerHTML template. */
export function escapeHTML(s: string): string {
  return s.replace(/[&<>"]/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] ?? c
  ))
}

/** Clamp v into [lo, hi]. `hi` may be below `lo`. */
export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), Math.max(lo, hi))
}
