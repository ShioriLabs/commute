import { Operator, OPERATORS } from '@commute/constants'

export function getOperatorByCode(code: string): typeof OPERATORS[Operator] | null {
  // Check own properties, so "toString" and friends don't resolve.
  if (!Object.hasOwn(OPERATORS, code)) return null
  return OPERATORS[code as Operator] ?? null
}
