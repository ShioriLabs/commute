/**
 * KA Bandara fares by city-side station code, always to or from BST. Pairs without BST are left
 * out, so the router never uses line A in the city. From airport-train.kci.id, 2026-09-28.
 */
export const AIRPORT_TERMINUS_CODE = 'BST'

export const AIRPORT_FARES: Record<string, number> = {
  // Promo fares from 2026-12-01, no end date given. Then BOO 130000, DPB 110000.
  BOO: 85000,
  DPB: 85000,
  MRI: 85000,
  SUDB: 85000,
  DU: 70000,
  RW: 40000,
  BPR: 35000
}

export function getAirportFare(fromCode: string, toCode: string): number | null {
  if (fromCode === AIRPORT_TERMINUS_CODE) return AIRPORT_FARES[toCode] ?? null
  if (toCode === AIRPORT_TERMINUS_CODE) return AIRPORT_FARES[fromCode] ?? null
  return null
}
