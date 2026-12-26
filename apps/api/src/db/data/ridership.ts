/**
 * Published per-station ridership, normalised to passengers per day. Use one series per operator:
 * KCI and LRTJBDB are gate in-out; MRTJ doesn't say, so may read up to 2x low. Refresh when
 * operators publish.
 */
export interface RidershipAnchor {
  stationId: string
  /** Gate taps per day, in + out. */
  gatePerDay?: number
  /** Riders changing trains per day. Absent for non-interchanges. */
  transitPerDay?: number
  /** Period the figure covers. */
  period: string
  /** The figure as printed. */
  published: string
  source: string
}

const KCI_SOURCE = 'https://kumparan.com/kumparanbisnis/rata-rata-pengguna-krl-jabodetabek-tembus-951-ribu-orang-per-hari-26O4H93l5Bz'
const MRTJ_SOURCE = 'https://koran-jakarta.com/2025-12-16/berikut-daftar-stasiun-mrt-jakarta-yang-paling-sibuk'
const LRTJBDB_SOURCE = 'https://data.goodstats.id/statistic/pengguna-lrt-jabodebek-tembus-21-juta-stasiun-dukuh-atas-tersibuk-zVhhb'

export const RIDERSHIP_ANCHORS: RidershipAnchor[] = [
  // KCI, busiest by gate. Jan-Nov 2025, except Bogor (H1 2026).
  {
    stationId: 'KCI-BOO',
    gatePerDay: 101_942, // 18,451,462 / 181
    period: '2026-01/06',
    published: '18.451.462 pergerakan: 9.371.057 gate in + 9.080.405 gate out (Jan-Jun 2026)',
    source: 'https://www.antaranews.com/berita/5668091/peron-6-7-dan-8-stasiun-bogor-layani-sf12-kai-lanjutkan-pengembangan-peron-dan-akses-ke-bogor-paledang'
  },
  {
    stationId: 'KCI-THB',
    gatePerDay: 89_126, // 29,768,022 / 334
    transitPerDay: 155_000, // 2nd-highest daily transfer volume, 2023
    period: '2025-01/11',
    published: '29.768.022 transaksi gate in-out (Jan-Nov 2025); 155.000 transit/hari (2023)',
    source: KCI_SOURCE
  },
  {
    stationId: 'KCI-SUD',
    gatePerDay: 67_543, // 22,559,386 / 334
    period: '2025-01/11',
    published: '22.559.386 transaksi gate in-out (Jan-Nov 2025)',
    source: KCI_SOURCE
  },
  {
    stationId: 'KCI-CTA',
    gatePerDay: 61_927, // 20,683,468 / 334
    period: '2025-01/11',
    published: '20.683.468 transaksi gate in-out (Jan-Nov 2025)',
    source: KCI_SOURCE
  },
  {
    stationId: 'KCI-BKS',
    gatePerDay: 60_407, // 20,176,011 / 334
    period: '2025-01/11',
    published: '20.176.011 transaksi gate in-out (Jan-Nov 2025)',
    source: KCI_SOURCE
  },
  {
    // Refresh now that Karet's traffic has moved here.
    stationId: 'KCI-SUDB',
    gatePerDay: 2_408, // 878,751 / 365
    period: '2025',
    published: '878.751 orang/tahun atau 2.408 orang/hari (studi MTI)',
    source: 'https://mti.or.id/penataan-stasiun-karet-untuk-keselamatan-dan-kenyamanan/'
  },
  {
    // Transit is about 5x its own gate traffic.
    stationId: 'KCI-MRI',
    gatePerDay: 29_699, // (5.55M in + 5.29M out) / 365
    transitPerDay: 158_000, // 57.67M / 365; 166,587 weekday, 149,930 weekend
    period: '2024',
    published: '5,55 juta gate in + 5,29 juta gate out; 57,67 juta transit (2024)',
    source: 'https://www.antaranews.com/berita/4810129/kai-memperkuat-fungsi-mobilitas-stasiun-manggarai-di-usia-107-tahun'
  },

  // MRTJ, November 2025. The source doesn't state the metric.
  {
    stationId: 'MRTJ-DKA',
    gatePerDay: 24_096, // 722,881 / 30
    period: '2025-11',
    published: '722.881 penumpang (November 2025)',
    source: MRTJ_SOURCE
  },
  {
    stationId: 'MRTJ-BLM',
    gatePerDay: 16_123, // 483,694 / 30
    period: '2025-11',
    published: '483.694 penumpang (November 2025)',
    source: MRTJ_SOURCE
  },
  {
    stationId: 'MRTJ-LBB',
    gatePerDay: 14_385, // 431,536 / 30
    period: '2025-11',
    published: '431.536 penumpang (November 2025)',
    source: MRTJ_SOURCE
  },
  {
    stationId: 'MRTJ-BHI',
    gatePerDay: 14_327, // 429,805 / 30
    period: '2025-11',
    published: '429.805 penumpang (November 2025)',
    source: MRTJ_SOURCE
  },
  {
    stationId: 'MRTJ-IST',
    gatePerDay: 11_099, // 332,974 / 30
    period: '2025-11',
    published: '332.974 penumpang (November 2025)',
    source: MRTJ_SOURCE
  },

  // LRTJBDB, gate in-out, Jan-Nov 2025.
  {
    stationId: 'LRTJBDB-DKA',
    gatePerDay: 22_601, // 7,548,845 / 334
    period: '2025-01/11',
    published: '7.548.845 transaksi gate in-out (Jan-Nov 2025)',
    source: LRTJBDB_SOURCE
  },
  {
    stationId: 'LRTJBDB-HAR',
    gatePerDay: 18_089, // 6,041,570 / 334
    period: '2025-01/11',
    published: '6.041.570 transaksi gate in-out (Jan-Nov 2025)',
    source: LRTJBDB_SOURCE
  },
  {
    stationId: 'LRTJBDB-KUA',
    gatePerDay: 14_156, // 4,727,984 / 334
    period: '2025-01/11',
    published: '4.727.984 transaksi gate in-out (Jan-Nov 2025)',
    source: LRTJBDB_SOURCE
  },
  {
    stationId: 'LRTJBDB-CKK',
    gatePerDay: 12_546, // 4,190,204 / 334
    period: '2025-01/11',
    published: '4.190.204 transaksi gate in-out (Jan-Nov 2025)',
    source: LRTJBDB_SOURCE
  }
]

/** Total demand per day: gate taps plus transfers. */
export function anchorDemand(anchor: RidershipAnchor): number {
  return (anchor.gatePerDay ?? 0) + (anchor.transitPerDay ?? 0)
}

export const RIDERSHIP_BY_STATION_ID: ReadonlyMap<string, RidershipAnchor>
  = new Map(RIDERSHIP_ANCHORS.map(anchor => [anchor.stationId, anchor]))
