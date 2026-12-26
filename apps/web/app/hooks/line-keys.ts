/**
 * Parse line keys (`KCI:C`). Kept apart from use-lines.ts so vitest can load it. Never throws on a
 * missing key.
 */

/** `KCI:C` to `KCI`. */
export function operatorOfLineKey(key: string | undefined | null): string | undefined {
  const [operator] = (key ?? '').split(':')
  return operator || undefined
}

/** `KCI:C` to `C`. */
export function codeOfLineKey(key: string | undefined | null): string {
  if (!key) return ''
  const [, code] = key.split(':')
  return code ?? key
}
