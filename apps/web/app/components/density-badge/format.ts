import type { DensityRange, StationDensity } from '@commute/schemas'

/** A forecast, so always say "biasanya". */
const WORDS = ['lengang', 'ramai', 'padat', 'sangat padat'] as const

const word = (level: number) => WORDS[Math.min(Math.max(level, 0), WORDS.length - 1)]!

/** The legend's rows. */
export const DENSITY_LEGEND = [
  { level: 0, name: 'Lengang' },
  { level: 1, name: 'Ramai' },
  { level: 2, name: 'Padat' },
  { level: 3, name: 'Sangat padat' }
] as const

/** Spell out a range; the model is unsure there. */
export function densityLabel(range: DensityRange | null): string | null {
  if (!range) return null
  if (range.min === range.max) return `Biasanya ${word(range.min)} jam segini`
  return `Biasanya ${word(range.min)} sampai ${word(range.max)} jam segini`
}

/** The device's hour; assumes WIB. */
export function densityHour(now: Date): number {
  return now.getHours()
}

/** The range for this hour. The board is already the service day's. */
export function currentHourRange(density: StationDensity | undefined, now: Date): DensityRange | null {
  return density?.hours[densityHour(now)]?.level ?? null
}
