/*
 * Parsing operator-qualified line keys (`KCI:C`).
 *
 * Split out of use-lines.ts so it is testable: that module imports SWR and
 * utils/fetcher, and the vitest config resolves neither, so anything importing
 * it cannot be covered. Same reasoning as criteria/labels.ts.
 *
 * Both helpers tolerate a missing key rather than throwing: right after a deploy
 * the app and the API can disagree on a shape, and a blank badge beats taking
 * down the whole result view.
 */

/** `KCI:C` -> `KCI`. Cheap enough to do inline; no dictionary needed. */
export function operatorOfLineKey(key: string | undefined | null): string | undefined {
  const [operator] = (key ?? '').split(':')
  return operator || undefined
}

/** `KCI:C` -> `C`, the bare code a roundel displays. */
export function codeOfLineKey(key: string | undefined | null): string {
  if (!key) return ''
  const [, code] = key.split(':')
  return code ?? key
}
