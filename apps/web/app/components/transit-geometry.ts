/*
 * Stand-in when a line key resolves to nothing.
 *
 * Happens during deploy skew, when a response references a line the cached
 * dictionary predates. Neutral grey is deliberate: it reads as "unknown line",
 * where any hue would read as a specific — and wrong — one.
 *
 * Must stay a 6-digit hex. getForegroundColor parses it, and a malformed value
 * yields NaN luminance, which silently resolves to 'LIGHT' and paints white
 * text on a white ground.
 */
export const LINE_COLOR_FALLBACK = '#888888'
