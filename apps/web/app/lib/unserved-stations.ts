/**
 * Stations on the map that no operator we cover serves yet. Never list a closed one here; it would
 * lose its page. See ~/lib/retired-stations.
 */
export interface UnservedStation {
  formattedName: string
  title: string
  message: string
}

export const UNSERVED_STATIONS: Record<string, UnservedStation> = {
  'KCI-GMR': {
    formattedName: 'Gambir',
    title: 'Belum Melayani Commuter Line',
    message: 'Stasiun Gambir saat ini hanya melayani kereta api antarkota dan belum melayani KRL Commuter Line. Stasiun Commuter Line terdekat adalah Gondangdia dan Juanda'
  }
}

export function getUnservedStation(operator: string, code: string): UnservedStation | null {
  return UNSERVED_STATIONS[`${operator}-${code}`] ?? null
}
