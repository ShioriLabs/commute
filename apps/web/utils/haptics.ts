/** A short buzz. Missing on iOS, and may throw in iframes. */
export function haptic(ms = 10) {
  if (typeof navigator === 'undefined' || !('vibrate' in navigator)) return
  try {
    navigator.vibrate(ms)
  } catch {
    // ignore
  }
}
