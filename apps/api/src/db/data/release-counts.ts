/**
 * Per-station counts from KCI press releases, for stations missing from ridership.ts. Feed the
 * density model only, never the station score. See docs/station-density.md.
 */
export interface ReleaseCount {
  stationId: string
  /** Riders from the start of service up to this hour. */
  count: number
  /** 24 is a whole day, averaged over the week unless `weekdayOnly`. */
  cutoffHour: 8 | 11 | 13 | 24
  weekdayOnly?: true
  /** Riders getting on (origin) or off (destination). */
  kind: 'boarding' | 'alighting'
  published: string
  /** The release, when the doc doesn't list it. */
  source?: string
}

export const RELEASE_COUNTS: ReleaseCount[] = [
  { stationId: 'KCI-SDM', count: 14_390, cutoffHour: 11, kind: 'boarding', published: '14.390 penumpang hingga 11.00' },
  { stationId: 'KCI-TNG', count: 12_000, cutoffHour: 13, kind: 'boarding', published: '~12 ribu hingga 13.00 (rekonstruksi)' },
  { stationId: 'KCI-BKST', count: 5_300, cutoffHour: 13, kind: 'boarding', published: '~5,3 ribu hingga 13.00 (rekonstruksi)' },
  { stationId: 'KCI-GDD', count: 19_504, cutoffHour: 11, kind: 'alighting', published: '19.504 penumpang hingga 11.00' },
  { stationId: 'KCI-JUA', count: 15_621, cutoffHour: 11, kind: 'alighting', published: '15.621 penumpang hingga 11.00' },
  // Normal day; ignore the 23,994 protest-day count.
  { stationId: 'KCI-PLM', count: 18_400, cutoffHour: 11, kind: 'alighting', published: '13.060 hingga 11.00 saat WFH (−29%), ~18,4 ribu hari normal' },
  {
    // Gate-in only: 706,562 / 151 days (Jan–May 2026), weekends included.
    stationId: 'KCI-PSE',
    count: 4_700,
    cutoffHour: 24,
    kind: 'boarding',
    published: 'Stasiun Pasar Senen 1.509.193 pelanggan Commuter Line Januari–Mei 2026 (gate in 706.562, gate out 802.631)',
    source: 'https://rri.co.id/bisnis/2514896/stasiun-pasar-senen-layani-315-juta-pelanggan-ka-jarak-jauh'
  },
  {
    // KRL only, without the Merak line. The end date is assumed: 332,000 / 23 days.
    stationId: 'KCI-RK',
    count: 14_400,
    cutoffHour: 24,
    kind: 'boarding',
    published: 'sepanjang Desember 2026: naik 332 ribu lebih, turun 327 ribu lebih',
    source: 'https://www.kci.id/informasi-publik/berita/jelang-libur-nataru-2026-layanan-commuter-line-sebagai-transportasi-andalan-di-wilayah-aglomerasi'
  },
  {
    stationId: 'KCI-DU',
    count: 14_500,
    cutoffHour: 24,
    weekdayOnly: true,
    kind: 'boarding',
    published: 'naik dan turun masing-masing 14-15 ribu orang per hari (Desember 2026)',
    source: 'https://www.kci.id/informasi-publik/berita/akan-lakukan-peremajaan-fasiltas-eskalator-kai-commuter-bangun-akses-sementara-passenger-crossing-untuk-fasilitas-pengguna-transit'
  }
]

export const RELEASE_COUNTS_BY_STATION_ID: ReadonlyMap<string, ReleaseCount>
  = new Map(RELEASE_COUNTS.map(r => [r.stationId, r]))

/** Riders changing trains, where ridership.ts has no transitPerDay. Add on top of gate boardings. */
export interface ReleaseTransit {
  stationId: string
  transitPerDay: number
  published: string
  source: string
}

export const RELEASE_TRANSIT: ReleaseTransit[] = [
  {
    // Tangerang line to loop, weekdays. Weekends are 77-80k.
    stationId: 'KCI-DU',
    transitPerDay: 94_000,
    published: 'transit 93-95 ribu orang per hari pada hari kerja (Desember 2026)',
    source: 'https://www.kci.id/informasi-publik/berita/akan-lakukan-peremajaan-fasiltas-eskalator-kai-commuter-bangun-akses-sementara-passenger-crossing-untuk-fasilitas-pengguna-transit'
  },
  {
    // A floor: 16,327 by 13:30 on New Year's Day 2025.
    stationId: 'KCI-KPB',
    transitPerDay: 16_327,
    published: 'transit Kampung Bandan 16.327 hingga pukul 13.30 (Rabu 1/1/2025)',
    source: 'https://www.kci.id/informasi-publik/berita/kai-commuter-catat-rapor-positif-layani-1-2-juta-pengguna-commuter-line-jelang-tahun-baru-2025'
  }
]

export const RELEASE_TRANSIT_BY_STATION_ID: ReadonlyMap<string, ReleaseTransit>
  = new Map(RELEASE_TRANSIT.map(r => [r.stationId, r]))
