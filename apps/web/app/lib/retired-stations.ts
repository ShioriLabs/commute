/**
 * Closed stations we still have data for. They keep their page, with a banner, and stay searchable.
 * For ones we never had, use ~/lib/unserved-stations.
 */
export interface RetiredStation {
  /** For the banner. Keep it short. */
  message: string
  /** Where to go instead, if clear. */
  redirect?: {
    label: string
    to: string
  }
}

export const RETIRED_STATIONS: Record<string, RetiredStation> = {
  // Closed September 2026, now part of Sudirman Baru/BNI City. Not in TOPOLOGY.
  'KCI-KAT': {
    message: 'Mulai September 2026, seluruh operasional Stasiun Karet dipindahkan ke Stasiun BNI City. Commuter Line sudah tidak berhenti di sini',
    redirect: {
      label: 'Lihat BNI City',
      to: '/stations/KCI/SUDB'
    }
  }
}

export function getRetiredStation(operator: string, code: string): RetiredStation | null {
  // Ignore case; URLs vary.
  return RETIRED_STATIONS[`${operator.toUpperCase()}-${code.toUpperCase()}`] ?? null
}
