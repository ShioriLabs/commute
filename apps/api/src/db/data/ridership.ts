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
  /** The gate figure leaves weekends out. */
  weekdayOnly?: true
  /** Period the figure covers. */
  period: string
  /** The figure as printed. */
  published: string
  source: string
}

const KCI_SOURCE = 'https://kumparan.com/kumparanbisnis/rata-rata-pengguna-krl-jabodetabek-tembus-951-ribu-orang-per-hari-26O4H93l5Bz'
const KCI_H1_2026_SOURCE = 'https://www.antaranews.com/berita/5633775/stasiun-bogor-tertinggi-layani-pergerakan-pelanggan-krl-semester-i-2026-kai-siapkan-operasional-sf12-bogor-line'
const MRTJ_SOURCE = 'https://koran-jakarta.com/2025-12-16/berikut-daftar-stasiun-mrt-jakarta-yang-paling-sibuk'
const MRTJ_2026_SOURCE = 'https://infoekonomi.id/2026/12/tembus-445-juta-pelanggan-angka-keterangkutan-mrt-jakarta-lampaui-target-pada-november-2026/'
const LRTJBDB_Q3_SOURCE = 'https://www.antaranews.com/berita/5773000/pengguna-lrt-jabodebek-tumbuh-18-persen-pada-september-2026'
const LRTJBDB_OCT_SOURCE = 'https://www.antaranews.com/berita/5831667/pengguna-lrt-jabodebek-tumbuh-176-persen-dukung-mobilitas-masyarakat-di-jabodebek'

export const RIDERSHIP_ANCHORS: RidershipAnchor[] = [
  // KCI's ten busiest by gate, plus Sudirman Baru and Manggarai.
  {
    stationId: 'KCI-BOO',
    gatePerDay: 101_942, // 18,451,462 / 181
    period: '2026-01/06',
    published: '18.451.462 pergerakan: 9.371.057 gate in + 9.080.405 gate out (Jan-Jun 2026)',
    source: 'https://www.antaranews.com/berita/5668091/peron-6-7-dan-8-stasiun-bogor-layani-sf12-kai-lanjutkan-pengembangan-peron-dan-akses-ke-bogor-paledang'
  },
  {
    stationId: 'KCI-THB',
    gatePerDay: 95_533, // 17,291,480 / 181
    transitPerDay: 155_000, // 2nd-highest daily transfer volume, 2023
    period: '2026-01/06',
    published: '17.291.480 pergerakan pelanggan (Jan-Jun 2026); 155.000 transit/hari (2023)',
    source: KCI_H1_2026_SOURCE
  },
  {
    stationId: 'KCI-SUD',
    gatePerDay: 72_256, // 13,078,339 / 181
    period: '2026-01/06',
    published: '13.078.339 pergerakan pelanggan (Jan-Jun 2026)',
    source: KCI_H1_2026_SOURCE
  },
  {
    stationId: 'KCI-CTA',
    gatePerDay: 63_346, // 11,465,614 / 181
    period: '2026-01/06',
    published: '11.465.614 pergerakan pelanggan (Jan-Jun 2026)',
    source: KCI_H1_2026_SOURCE
  },
  {
    stationId: 'KCI-BKS',
    gatePerDay: 63_126, // 11,425,878 / 181
    period: '2026-01/06',
    published: '11.425.878 pergerakan pelanggan (Jan-Jun 2026)',
    source: KCI_H1_2026_SOURCE
  },
  {
    stationId: 'KCI-DPB',
    gatePerDay: 55_705, // 18,605,476 / 334
    period: '2025-01/11',
    published: '18.605.476 transaksi gate in-out (Jan-Nov 2025)',
    source: KCI_SOURCE
  },
  {
    stationId: 'KCI-BJD',
    gatePerDay: 54_412, // 18,173,763 / 334
    period: '2025-01/11',
    published: '18.173.763 transaksi gate in-out (Jan-Nov 2025)',
    source: KCI_SOURCE
  },
  {
    stationId: 'KCI-TEB',
    gatePerDay: 53_267, // 17,791,121 / 334
    period: '2025-01/11',
    published: '17.791.121 transaksi gate in-out (Jan-Nov 2025)',
    source: KCI_SOURCE
  },
  {
    stationId: 'KCI-CW',
    gatePerDay: 45_554, // 15,215,193 / 334
    period: '2025-01/11',
    published: '15.215.193 transaksi gate in-out (Jan-Nov 2025)',
    source: KCI_SOURCE
  },
  {
    stationId: 'KCI-JAKK',
    gatePerDay: 42_538, // 14,207,593 / 334
    period: '2025-01/11',
    published: '14.207.593 transaksi gate in-out (Jan-Nov 2025)',
    source: KCI_SOURCE
  },
  {
    // After taking over Karet's traffic on 1 Sep 2026.
    stationId: 'KCI-SUDB',
    gatePerDay: 24_216, // 14,385 on + 9,831 off
    weekdayOnly: true,
    period: '2026-12',
    published: 'rata-rata hari kerja 14.385 naik + 9.831 turun (Desember 2026)',
    source: 'https://www.kci.id/informasi-publik/berita/tingkatkan-kenyamanan-pengguna-kai-commuter-bangun-sistem-ventilasi-udara-di-area-peron-stasiun-bni-city-tingkatkan-kenyamanan-pengguna-kai-commuter-bangun-sistem-ventilasi-udara-di-area-peron-stasiun-bni-city'
  },
  {
    // Transit is about 5x its own gate traffic.
    stationId: 'KCI-MRI',
    gatePerDay: 32_866, // 985,983 / 30
    transitPerDay: 158_000, // 57.67M / 365 in 2024; 166,587 weekday, 149,930 weekend
    period: '2026-09',
    published: '500.934 gate in + 485.049 gate out (September 2026); 57,67 juta transit (2024)',
    source: 'https://jambi.antaranews.com/rilis-pers/5791381/lrt-jakarta-sudah-sampai-manggarai-kai-dukung-penyelesaian-akses-langsung-ke-stasiun-kai-manggarai'
  },

  // MRTJ, November 2026, except Istora (2025). The source doesn't state the metric.
  {
    stationId: 'MRTJ-DKA',
    gatePerDay: 25_740, // 772,186 / 30
    period: '2026-11',
    published: '772.186 pelanggan (November 2026)',
    source: MRTJ_2026_SOURCE
  },
  {
    stationId: 'MRTJ-BLM',
    gatePerDay: 15_955, // 478,642 / 30
    period: '2026-11',
    published: '478.642 pelanggan (November 2026)',
    source: MRTJ_2026_SOURCE
  },
  {
    stationId: 'MRTJ-LBB',
    gatePerDay: 15_450, // 463,500 / 30
    period: '2026-11',
    published: '463.500 pelanggan (November 2026)',
    source: MRTJ_2026_SOURCE
  },
  {
    stationId: 'MRTJ-BHI',
    gatePerDay: 15_222, // 456,660 / 30
    period: '2026-11',
    published: '456.660 pelanggan (November 2026)',
    source: MRTJ_2026_SOURCE
  },
  {
    stationId: 'MRTJ-IST',
    gatePerDay: 11_099, // 332,974 / 30
    period: '2025-11',
    published: '332.974 penumpang (November 2025)',
    source: MRTJ_SOURCE
  },

  // LRTJBDB, gate in-out.
  {
    stationId: 'LRTJBDB-DKA',
    gatePerDay: 25_744, // 7,028,018 / 273
    period: '2026-01/09',
    published: '3.773.510 masuk + 3.254.508 keluar (Jan-Sep 2026)',
    source: LRTJBDB_Q3_SOURCE
  },
  {
    stationId: 'LRTJBDB-HAR',
    gatePerDay: 22_642, // 701,917 / 31
    period: '2026-10',
    published: '348.648 masuk + 353.269 keluar (Oktober 2026)',
    source: LRTJBDB_OCT_SOURCE
  },
  {
    stationId: 'LRTJBDB-KUA',
    gatePerDay: 17_995, // 557,858 / 31
    period: '2026-10',
    published: '284.769 masuk + 273.089 keluar (Oktober 2026)',
    source: LRTJBDB_OCT_SOURCE
  },
  {
    stationId: 'LRTJBDB-CKK',
    gatePerDay: 14_562, // 3,975,290 / 273
    period: '2026-01/09',
    published: '1.998.624 masuk + 1.976.666 keluar (Jan-Sep 2026)',
    source: LRTJBDB_Q3_SOURCE
  },
  {
    stationId: 'LRTJBDB-PAN',
    gatePerDay: 11_140, // 3,720,789 / 334
    period: '2025-01/11',
    published: '3.720.789 transaksi gate in-out (Jan-Nov 2025)',
    source: KCI_SOURCE
  },
  {
    stationId: 'LRTJBDB-TMI',
    gatePerDay: 6_957, // 1,899,222 / 273
    period: '2026-01/09',
    published: '993.066 masuk + 906.156 keluar (Jan-Sep 2026)',
    source: LRTJBDB_Q3_SOURCE
  },
  {
    stationId: 'LRTJBDB-KAM',
    gatePerDay: 4_289, // 1,170,912 / 273
    period: '2026-01/09',
    published: '601.042 masuk + 569.870 keluar (Jan-Sep 2026)',
    source: LRTJBDB_Q3_SOURCE
  },
  {
    stationId: 'LRTJBDB-HAL',
    gatePerDay: 2_543, // 694,281 / 273
    period: '2026-01/09',
    published: '372.735 masuk + 321.546 keluar (Jan-Sep 2026)',
    source: LRTJBDB_Q3_SOURCE
  }
]

/** Total demand per day: gate taps plus transfers. */
export function anchorDemand(anchor: RidershipAnchor): number {
  return (anchor.gatePerDay ?? 0) + (anchor.transitPerDay ?? 0)
}

export const RIDERSHIP_BY_STATION_ID: ReadonlyMap<string, RidershipAnchor>
  = new Map(RIDERSHIP_ANCHORS.map(anchor => [anchor.stationId, anchor]))
