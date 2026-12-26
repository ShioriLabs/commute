export interface TJTariff {
  /** First day in force, Jakarta date. Null for the oldest. */
  from: string | null
  fare: number
  /** Later taps in the same journey are free. Assumes it fits the 3-hour window. */
  freeTransfers: boolean
  /** Any card gets the integrated fare with MRT and LRT Jakarta, taken at the gate. */
  integratedAtGate: boolean
}

/**
 * TransJakarta tariffs for BRT and non-BRT, newest first. 1 January 2027 is still a Rp1 day.
 * PROVISIONAL: the 2027 row is from Dishub slides and a JakLingko trial handbook (2026-12-26). Check
 * it against the decree.
 */
export const TJ_TARIFFS: readonly TJTariff[] = [
  { from: '2027-01-02', fare: 5000, freeTransfers: true, integratedAtGate: true },
  { from: null, fare: 3500, freeTransfers: false, integratedAtGate: false }
]

/** The tariff on a Jakarta date (YYYY-MM-DD). */
export function tjTariffOn(date: string): TJTariff {
  return TJ_TARIFFS.find(({ from }) => from === null || date >= from)!
}
