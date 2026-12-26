import type { FareJourneyLabel } from '@commute/schemas'

/** A full Record, so a new label breaks the build. One word each, or they truncate at 320px. */
export const JOURNEY_LABELS: Record<FareJourneyLabel, string> = {
  CHEAPEST: 'Termurah',
  FEWEST_CHANGES: 'Paling santai',
  LEAST_WALKING: 'Minim jalan',
  SHORTEST_WAIT: 'Sering lewat'
}

/** Longer forms, not shown yet. SHORTEST_WAIT means "comes often", never "arrives sooner". */
export const JOURNEY_LABEL_DESCRIPTIONS: Record<FareJourneyLabel, string> = {
  CHEAPEST: 'Tarifnya paling murah di antara pilihan ini',
  FEWEST_CHANGES: 'Paling jarang gonta-ganti kendaraan',
  LEAST_WALKING: 'Jalan kakinya paling pendek',
  SHORTEST_WAIT: 'Kendaraannya paling sering lewat, jadi rata-rata nunggunya paling sebentar'
}
