/** Region codes: the IATA code of the core city's nearest airport. */
export const REGIONS = {
  CGK: { code: 'CGK', name: 'Jabodetabek' },
  BDO: { code: 'BDO', name: 'Bandung Raya' },
  YIA: { code: 'YIA', name: 'Jogja-Solo' },
  NUL: { code: 'NUL', name: 'Unknown' }
} as const

export type RegionCode = keyof (typeof REGIONS)

/** Transit modes, named after GTFS `route_type`. MONORAIL is the airport Kalayang. */
export const TRANSIT_MODES = {
  RAIL: { name: 'RAIL', gtfsRouteType: 2, label: 'Kereta' },
  SUBWAY: { name: 'SUBWAY', gtfsRouteType: 1, label: 'MRT' },
  TRAM: { name: 'TRAM', gtfsRouteType: 0, label: 'LRT' },
  BUS: { name: 'BUS', gtfsRouteType: 3, label: 'Bus' },
  MONORAIL: { name: 'MONORAIL', gtfsRouteType: 12, label: 'Kalayang' }
} as const

export type TransitMode = keyof typeof TRANSIT_MODES

/**
 * Operators, with GTFS `agency.txt` fields. Codes are ours, not the operators' feed IDs. `mode` is
 * the predominant mode only.
 */
export const OPERATORS = {
  KCI: {
    code: 'KCI',
    name: 'Commuter Line',
    url: 'https://kci.id/',
    timezone: 'Asia/Jakarta',
    lang: 'id',
    mode: 'RAIL'
  },
  MRTJ: {
    code: 'MRTJ',
    name: 'MRT Jakarta',
    url: 'https://jakartamrt.co.id/',
    timezone: 'Asia/Jakarta',
    lang: 'id',
    mode: 'SUBWAY'
  },
  LRTJ: {
    code: 'LRTJ',
    name: 'LRT Jakarta',
    url: 'https://lrtjakarta.co.id/',
    timezone: 'Asia/Jakarta',
    lang: 'id',
    mode: 'TRAM'
  },
  LRTJBDB: {
    code: 'LRTJBDB',
    name: 'LRT Jabodebek',
    url: 'https://lrtjabodebek.kai.id/',
    timezone: 'Asia/Jakarta',
    lang: 'id',
    mode: 'TRAM'
  },
  TJ: {
    code: 'TJ',
    name: 'TransJakarta',
    // From TransJakarta's own GTFS agency.txt.
    url: 'https://transjakarta.co.id/',
    timezone: 'Asia/Jakarta',
    lang: 'id',
    mode: 'BUS'
  },
  // Soekarno-Hatta people-mover (Kalayang). CGK here is the airport, not REGIONS.CGK.
  APCGK: {
    code: 'APCGK',
    name: 'Kalayang Bandara',
    url: 'https://soekarnohatta.injourneyairports.id/',
    timezone: 'Asia/Jakarta',
    lang: 'id',
    mode: 'MONORAIL'
  },
  // Placeholder for unknown codes; never served.
  NUL: {
    code: 'NUL',
    name: 'Unknown',
    url: '',
    timezone: 'Asia/Jakarta',
    lang: 'id',
    mode: 'RAIL'
  }
} as const satisfies Record<string, {
  code: string
  name: string
  url: string
  timezone: string
  lang: string
  mode: TransitMode
}>

export type Operator = keyof (typeof OPERATORS)

/** Operators in the JakLingko integrated fare. KCI and LRT Jabodebek are not. */
export const JAKLINGKO_OPERATORS: ReadonlySet<Operator> = new Set(['MRTJ', 'LRTJ', 'TJ'])

/** MRT Jakarta stations by CMS slug. Update when a re-sponsored station drops out of a sync. */
export const MRTJ_STATIONS_BY_SLUG: Record<string, { code: string, name: string }> = {
  'stasiun-lebak-bulus': { code: 'LBB', name: 'Lebak Bulus' },
  'stasiun-fatmawati-indomaret': { code: 'FTM', name: 'Fatmawati' },
  'stasiun-cipete-raya': { code: 'CPR', name: 'Cipete Raya' },
  'stasiun-haji-nawi': { code: 'HJN', name: 'Haji Nawi' },
  'stasiun-blok-a': { code: 'BLA', name: 'Blok A' },
  'stasiun-blok-m-bca': { code: 'BLM', name: 'Blok M' },
  'stasiun-asean': { code: 'SSM', name: 'ASEAN' },
  'stasiun-senayan-mastercard': { code: 'SNY', name: 'Senayan' },
  'stasiun-istora-mandiri': { code: 'IST', name: 'Istora' },
  'stasiun-bendungan-hilir': { code: 'BNH', name: 'Bendungan Hilir' },
  'stasiun-setiabudi-astra': { code: 'STB', name: 'Setiabudi' },
  'stasiun-dukuh-atas-bni': { code: 'DKA', name: 'Dukuh Atas' },
  'bundaran-hi-bank-jakarta': { code: 'BHI', name: 'Bundaran HI' }
}

/**
 * Platform number to station code, Phase 1A only. Keep PGD and EQS even though LRT Jakarta uses KPG
 * and EQT.
 */
export const LRTJ_STATION_CODES: Record<number, string> = {
  6: 'PGD',
  5: 'BVU',
  4: 'BVS',
  3: 'PUM',
  2: 'EQS',
  1: 'VEL'
}

export const AMENITY_TYPES = {
  TOILET: 'Toilet',
  TOILET_ACCESSIBLE: 'Toilet Difabel',
  PARKING: 'Parkir',
  BIKE_PARKING: 'Parkir Sepeda',
  WIFI: 'WiFi',
  CHARGING_STATION: 'Charging Station',
  PRAYING_ROOM: 'Mushola',
  ESCALATOR_UNPAID: 'Eskalator (Area Umum)',
  ESCALATOR_PAID: 'Eskalator (Area Berbayar)',
  ELEVATOR_UNPAID: 'Lift (Area Umum)',
  ELEVATOR_PAID: 'Lift (Area Berbayar)',
  LOCKERS: 'Loker',
  NURSING_ROOM: 'Ruang Menyusui'
} as const

export type AmenityType = keyof typeof AMENITY_TYPES

/**
 * `hub`: several stations in one complex. `integrated`: one place to a rider. `directional`: one
 * halte split by direction. Mirror apps/api/src/db/schemas/hubs.ts.
 */
export type HubKind = 'hub' | 'integrated' | 'directional'

/** UI label per kind. `directional` gets a plain one, since crossing needs a tap-out. */
export const HUB_KIND_LABEL: Record<HubKind, string> = {
  hub: 'Pumpunan Moda',
  integrated: 'Stasiun Terintegrasi',
  directional: 'Halte'
}

/** Upper bound of station and hub scores. utils/fuzzy-match.ts spaces its tiers on it. */
export const STATION_SCORE_MAX = 100

/** Departure time grid for cache keys and the web picker, in minutes. Must divide 60. */
export const DEPARTURE_SLOT_MINUTES = 20

export type TransferDataType = 'INTERNAL' | 'EXTERNAL'

/**
 * How the rider pays. JAKLINGKO gets the integrated MRTJ/LRTJ/TJ fare, and so does STORED_VALUE from
 * 2 January 2027. QRIS_TAP doesn't, and pays full surcharges.
 */
export const PAYMENT_METHODS = {
  STORED_VALUE: 'STORED_VALUE',
  JAKLINGKO: 'JAKLINGKO',
  QRIS_TAP: 'QRIS_TAP'
} as const

export type PaymentMethod = keyof typeof PAYMENT_METHODS

/** What a fare depends on beyond the path. */
export interface FareContext {
  paymentMethod: PaymentMethod
  departureAt: Date
}

/**
 * National holidays (YYYY-MM-DD), run as Sundays. Update yearly from the SKB (mid-September,
 * setneg.go.id).
 */
export const HOLIDAYS: ReadonlySet<string> = new Set([
  '2026-01-01', // Tahun Baru Masehi
  '2026-01-17', // Isra Mikraj
  '2026-02-17', // Tahun Baru Imlek
  '2026-03-19', // Hari Suci Nyepi
  '2026-03-20', // Idulfitri
  '2026-03-21', // Idulfitri
  '2026-04-03', // Wafat Isa Almasih
  '2026-05-01', // Hari Buruh
  '2026-05-14', // Kenaikan Isa Almasih
  '2026-05-27', // Iduladha
  '2026-05-31', // Hari Lahir Pancasila
  '2026-06-01', // Waisak
  '2026-06-16', // Tahun Baru Islam
  '2026-08-17', // Hari Kemerdekaan
  '2026-08-25', // Maulid Nabi
  '2026-12-25', // Hari Raya Natal
  '2027-01-01', // Tahun Baru Masehi
  '2027-01-05', // Isra Mikraj 1448 H
  '2027-02-06', // Tahun Baru Imlek
  '2027-03-08', // Hari Suci Nyepi
  '2027-03-10', // Idulfitri
  '2027-03-11', // Idulfitri
  '2027-03-26', // Wafat Isa Almasih
  '2027-03-28', // Paskah
  '2027-05-01', // Hari Buruh
  '2027-05-06', // Kenaikan Isa Almasih
  '2027-05-17', // Iduladha
  '2027-05-20', // Waisak
  '2027-06-01', // Hari Lahir Pancasila
  '2027-06-06', // Tahun Baru Islam
  '2027-08-15', // Maulid Nabi
  '2027-08-17', // Hari Kemerdekaan
  '2027-12-25', // Hari Raya Natal
  '2027-12-26', // Isra Mikraj 1449 H, second this year
  '2028-01-01' // Tahun Baru Masehi, in case the 2028 update is late
])

/** Cuti bersama, from the same SKB. Affects CUTI_BERSAMA_WEEKEND_OPERATORS only. */
export const CUTI_BERSAMA: ReadonlySet<string> = new Set([
  '2026-12-24', // Natal
  '2027-02-05', // Tahun Baru Imlek
  '2027-03-09', // Idulfitri
  '2027-03-12', // Idulfitri
  '2027-03-15', // Idulfitri
  '2027-03-25', // Wafat Isa Almasih
  '2027-05-18', // Iduladha
  '2027-05-19', // Waisak
  '2027-12-24' // Natal
])

/** Operators on weekend timetables and fares on cuti bersama. */
export const CUTI_BERSAMA_WEEKEND_OPERATORS: ReadonlySet<string> = new Set(['LRTJBDB'])

/** Days when some operators charge a token fare, such as Rp1. */
export interface FarePromo {
  dates: readonly string[] // YYYY-MM-DD, Jakarta
  operators: ReadonlySet<Operator>
  fare: number // per tap-out
  label: string
  /** Whether QRIS Tap gets it too. */
  qrisTap: boolean
}

/** Add one entry per announcement. Check the operators each time: 17 August 2026 had KRL too. */
export const FARE_PROMOS: readonly FarePromo[] = [
  {
    dates: ['2026-12-24', '2026-12-25', '2026-12-31', '2027-01-01'],
    operators: new Set(['MRTJ', 'LRTJ', 'TJ']),
    fare: 1,
    label: 'Tarif khusus Natal dan Tahun Baru',
    qrisTap: true // announcements skip it, but riders do get it
  },
  {
    dates: ['2026-12-31', '2027-01-01'],
    operators: new Set(['KCI', 'LRTJBDB']),
    fare: 1,
    label: 'Tarif khusus Tahun Baru',
    qrisTap: true
  }
]

/**
 * Transfers through a paid area, which charge riders who only walk through. The free south entry to
 * JPM Dukuh Atas is field-verified. KAI's 15-minute limit on the Rp1 rate is not modelled.
 */
export interface SurchargedCorridor {
  stationIds: [string, string]
  gatedStationId: string // station whose gates charge the fee
  throughOperator: Operator // a ride on this operator here waives it
  discountedFare: number // STORED_VALUE / JAKLINGKO
  fullFare: number // QRIS_TAP
  label: string
  /** Metres walked inside the paid area, which gate-to-gate distances miss. */
  internalWalkM?: number
}

export const SURCHARGED_CORRIDORS: SurchargedCorridor[] = [
  {
    stationIds: ['KCI-SUD', 'LRTJBDB-DKA'],
    gatedStationId: 'KCI-SUD',
    throughOperator: 'KCI',
    discountedFare: 1,
    fullFare: 3000,
    label: 'Transit berbayar via Peron Sudirman',
    internalWalkM: 140
  }
]

/** Lines behind their own gates at shared stations, keyed `${operator}:${lineCode}`. */
export const SEPARATELY_GATED_LINES: ReadonlySet<string> = new Set(['KCI:A'])

export function isSeparatelyGated(operator: string, lineCode: string): boolean {
  return SEPARATELY_GATED_LINES.has(`${operator}:${lineCode}`)
}

export const CIKARANG_LOOP_LINE_INTERLINING_STATION_CODES = new Set([
  'CKR',
  'TLM',
  'CIT',
  'TB',
  'BKST',
  'BKS',
  'KRI',
  'CUK',
  'KLDB',
  'BUA',
  'KLD',
  'JNG'
])

/**
 * Platforms per direction, keyed `${stationId}:${lineCode}:${nextHopCode}`, with an optional
 * `<${prevHopCode}` read only by the router. Read the next hop off the direction group's `key`. Add
 * verified entries only: a wrong badge is worse than none.
 */
export const PLATFORM_CODES: Record<string, string> = {
  // Cakung, field-verified. Both Jakarta-bound groups leave via KLDB.
  'KCI-CUK:C:KRI': '1/2',
  'KCI-CUK:C:KLDB': '3/4',

  // Sudirman, field-verified
  'KCI-SUD:C:SUDB': '1',
  'KCI-SUD:C:MRI': '2',

  // Kranji, field-verified; overrides Wikipedia
  'KCI-KRI:C:BKS': '1',
  'KCI-KRI:C:CUK': '2',

  // Manggarai (Lin Cikarang), rider report Jul 2026. Recheck often; it keeps changing.
  'KCI-MRI:C:SUD': '1/2',
  'KCI-MRI:C:MTR': '3/4',

  // Manggarai (Lin Bogor), rider report
  'KCI-MRI:B:CKI': '9/10',
  'KCI-MRI:B:TEB': '11/12',

  // Jatinegara, rider report; overrides Wikipedia
  'KCI-JNG:C:MTR': '2', // towards Manggarai/Kampung Bandan
  'KCI-JNG:C:POK': '5', // towards Pasar Senen/Kampung Bandan
  // Eastbound depends on where the train came from (field check 2026-12-02).
  'KCI-JNG:C:KLD<MTR': '1', // from Manggarai
  'KCI-JNG:C:KLD<POK': '6', // from Pasar Senen (inferred)

  // Matraman; entries from here on follow id.wikipedia layouts unless noted
  'KCI-MTR:C:MRI': '1',
  'KCI-MTR:C:JNG': '2',

  // Tanah Abang, new building. Rangkasbitung trains leave from 5/6.
  'KCI-THB:C:DU': '1',
  'KCI-THB:C:KAT': '2',
  'KCI-THB:R:PLM': '5/6',

  // Duri; platform 5 is the Tangerang terminus
  'KCI-DU:C:AK': '1',
  'KCI-DU:C:THB': '2',
  'KCI-DU:T:GGL': '5',

  // Lin Cikarang, eastern corridor
  'KCI-KLD:C:BUA': '1', // Klender, to Cikarang
  'KCI-KLD:C:JNG': '2', // to Jatinegara/Kampung Bandan
  'KCI-BUA:C:KLDB': '1', // Buaran, to Cikarang
  'KCI-BUA:C:KLD': '2',

  // Lin Bogor, south. Numbering flips between neighbours; never extrapolate.
  'KCI-CW:B:TEB': '1', // Cawang
  'KCI-CW:B:DRN': '2',
  'KCI-DRN:B:CW': '1', // Duren Kalibata
  'KCI-DRN:B:PSMB': '2',
  'KCI-PSMB:B:DRN': '1', // Pasar Minggu Baru
  'KCI-PSMB:B:PSM': '2',
  'KCI-PSM:B:PSMB': '1/2', // Pasar Minggu
  'KCI-PSM:B:TNT': '3/4',
  'KCI-TEB:B:MRI': '2', // Tebet, reversed
  'KCI-TEB:B:CW': '1',
  'KCI-LNA:B:TNT': '1', // Lenteng Agung
  'KCI-LNA:B:UP': '2',
  'KCI-TNT:B:PSM': '2', // Tanjung Barat, reversed
  'KCI-TNT:B:LNA': '1',
  'KCI-UP:B:LNA': '2', // Universitas Pancasila, reversed
  'KCI-UP:B:UI': '1',
  'KCI-CKI:B:GDD': '1', // Cikini
  'KCI-CKI:B:MRI': '2',

  // Lin Bogor, city centre
  'KCI-GDD:B:JUA': '1', // Gondangdia
  'KCI-GDD:B:CKI': '2',
  'KCI-JUA:B:SW': '1', // Juanda
  'KCI-JUA:B:GDD': '2',
  'KCI-SW:B:MGB': '1', // Sawah Besar
  'KCI-SW:B:JUA': '2',
  'KCI-MGB:B:JAY': '1', // Mangga Besar
  'KCI-MGB:B:SW': '2',
  'KCI-JAY:B:JAKK': '1', // Jayakarta
  'KCI-JAY:B:MGB': '2',

  // Lin Bogor, Depok. Universitas Indonesia is reversed.
  'KCI-UI:B:POC': '1', // Universitas Indonesia
  'KCI-UI:B:UP': '2',
  'KCI-POC:B:UI': '1', // Pondok Cina
  'KCI-POC:B:DPB': '2',

  // Lin Bogor, south of Depok. Bojonggede and Cilebut are reversed. Citayam is rider-reported.
  'KCI-CTA:B:DP': '1',
  'KCI-CTA:B:BJD': '2',
  'KCI-CTA:B:PDRG': '2',
  'KCI-BJD:B:CTA': '2', // Bojonggede
  'KCI-BJD:B:CLT': '1',
  'KCI-CLT:B:BJD': '2', // Cilebut
  'KCI-CLT:B:BOO': '1',

  // Lin Tangerang. Skip Rawa Buaya: platform 2 serves both ways.
  'KCI-BOI:T:TKO': '1', // Bojong Indah
  'KCI-BOI:T:RW': '2',
  'KCI-KDS:T:RW': '1', // Kalideres
  'KCI-KDS:T:PI': '2',
  'KCI-PI:T:KDS': '1', // Poris
  'KCI-PI:T:BPR': '2',
  'KCI-TTI:T:BPR': '1', // Tanah Tinggi
  'KCI-TTI:T:TNG': '2',

  // Lin Cikarang, far east. These two neighbours are opposite.
  'KCI-CIT:C:TLM': '1', // Cibitung
  'KCI-CIT:C:TB': '2',
  'KCI-TLM:C:CIT': '1', // Metland Telagamurni
  'KCI-TLM:C:CKR': '2',

  // Lin Rangkasbitung, Tanah Abang to Serpong. Jurangmangu and Sudimara are reversed.
  'KCI-PLM:R:KBY': '1', // Palmerah
  'KCI-PLM:R:THB': '2',
  'KCI-KBY:R:PDJ': '1', // Kebayoran
  'KCI-KBY:R:PLM': '2',
  'KCI-PDJ:R:JMU': '1', // Pondok Ranji
  'KCI-PDJ:R:KBY': '2',
  'KCI-JMU:R:PDJ': '1', // Jurangmangu, reversed
  'KCI-JMU:R:SDM': '2',
  'KCI-SDM:R:RU': '1', // Sudimara
  'KCI-SDM:R:JMU': '2',
  'KCI-RU:R:SRP': '1', // Rawa Buntu
  'KCI-RU:R:SDM': '2',
  'KCI-CSK:R:CC': '1', // Cisauk
  'KCI-CSK:R:SRP': '2',

  // Lin Rangkasbitung, Cicayur to Rangkasbitung. Cilejit, Daru and Tenjo are reversed.
  'KCI-CC:R:JTK': '1', // Cicayur
  'KCI-CC:R:CSK': '2',
  'KCI-JTK:R:PRP': '1', // Jatake
  'KCI-JTK:R:CC': '2',
  'KCI-PRP:R:CJT': '1/2', // Parung Panjang
  'KCI-PRP:R:JTK': '3/4',
  'KCI-DAR:R:CJT': '1', // Daru, reversed
  'KCI-DAR:R:TEJ': '2',
  'KCI-TEJ:R:DAR': '1', // Tenjo, reversed
  'KCI-TEJ:R:TGS': '2',
  'KCI-CKY:R:MJ': '1', // Cikoya
  'KCI-CKY:R:TGS': '2',
  'KCI-MJ:R:CTR': '1', // Maja
  'KCI-MJ:R:CKY': '2',
  'KCI-CTR:R:RK': '1', // Citeras
  'KCI-CTR:R:MJ': '2',

  // Lin Cikarang, far east. These two are opposite.
  'KCI-BKST:C:TB': '1', // Bekasi Timur
  'KCI-BKST:C:BKS': '2',
  'KCI-KLDB:C:BUA': '1', // Klender Baru
  'KCI-KLDB:C:CUK': '2',

  // Lin Cikarang, Pasar Senen branch
  'KCI-POK:C:JNG': '1', // Pondok Jati
  'KCI-POK:C:KMT': '2',
  'KCI-KMT:C:POK': '1', // Kramat
  'KCI-KMT:C:GST': '2',
  // Gang Sentiong, rider report; the published diagram labels tracks by loop route
  'KCI-GST:C:KMT': '1',
  'KCI-GST:C:PSE': '2',
  'KCI-KMO:C:PSE': '1', // Kemayoran
  'KCI-KMO:C:RJW': '2',
  'KCI-RJW:C:KMO': '1', // Rajawali
  'KCI-RJW:C:KPB': '2',

  // Lin Cikarang, west. Karet closed in September 2026.
  'KCI-SUDB:C:THB': '1', // BNI City
  'KCI-SUDB:C:SUD': '2',

  // Depok; platforms 2 and 3 serve both ways, so skip them
  'KCI-DP:B:DPB': '1',
  'KCI-DP:B:CTA': '4',

  // Depok Baru, rider report; skip platform 2, which serves both ways
  'KCI-DPB:B:POC': '1',
  'KCI-DPB:B:DP': '3',

  // Lin Tangerang, Duri end. Pesing is reversed. Batu Ceper's 1/2 belong to other trains.
  'KCI-GGL:T:DU': '2', // Grogol
  'KCI-GGL:T:PSG': '1',
  'KCI-PSG:T:GGL': '1', // Pesing, reversed
  'KCI-PSG:T:TKO': '2',
  'KCI-TKO:T:PSG': '2', // Taman Kota
  'KCI-TKO:T:BOI': '1',
  'KCI-BPR:T:PI': '4', // Batu Ceper
  'KCI-BPR:T:TTI': '3',

  // Lin Tanjung Priok. Skip platforms 3 and 4, which are freight.
  'KCI-AC:TP:KPB': '1', // Ancol
  'KCI-AC:TP:JIS': '2',
  // JIS uses a single platform for every departure.
  'KCI-JIS:TP:AC': '1',
  // Tanjung Priok, terminus
  'KCI-TPK:TP:JIS': '1/2'

  // Don't fill in without a field check: Jatinegara eastbound (depends on the arrival route), RW,
  // TB, SRP, TGS, CJT, RK, CKR, AK, BKS, PSE, KPB, PDRG, CBN, JAKK, BOO, NMO, TNG. Short-turn
  // groups have no next hop, so a key for them does nothing.
}

/** Thirds of a train, in its direction of travel. See docs/best-car-position.md. */
export const CarPosition = {
  FRONT: 1 << 0,
  MIDDLE: 1 << 1,
  BACK: 1 << 2
} as const
/** 0 is no data, 7 is any car. Never send either. */
export type CarPositionMask = number

export interface CarPositionWindow {
  /** 'HH:mm', inclusive, on the 03:00 service-day clock. */
  from: string
  /** 'HH:mm', exclusive; '03:00' means end of service day. */
  to: string
  /** Omitted = every day. */
  days?: ('WD' | 'SAT' | 'SUN')[]
  mask: CarPositionMask
}

export type CarPositionValue = CarPositionMask | CarPositionWindow[]

/**
 * Where to board, keyed `${alightStationId}:${lineCode}:${prevHopCode}:${target}`. Target is an
 * exit id, `transfer:${lineCode}`, `transfer:${stationId}` or `*`. Bump API_VERSION on edits.
 */
export const CAR_POSITIONS: Record<string, CarPositionValue> = {
  // Jatinegara to Kranji: middle for any exit, both ways (rider report)
  'KCI-JNG:C:KLD:*': CarPosition.MIDDLE,
  'KCI-JNG:C:MTR:*': CarPosition.MIDDLE,
  'KCI-JNG:C:POK:*': CarPosition.MIDDLE,
  'KCI-KLD:C:JNG:*': CarPosition.MIDDLE,
  'KCI-KLD:C:BUA:*': CarPosition.MIDDLE,
  'KCI-BUA:C:KLD:*': CarPosition.MIDDLE,
  'KCI-BUA:C:KLDB:*': CarPosition.MIDDLE,
  'KCI-KLDB:C:BUA:*': CarPosition.MIDDLE,
  'KCI-KLDB:C:CUK:*': CarPosition.MIDDLE,
  'KCI-CUK:C:KLDB:*': CarPosition.MIDDLE,
  'KCI-CUK:C:KRI:*': CarPosition.MIDDLE,
  'KCI-KRI:C:CUK:*': CarPosition.MIDDLE,
  'KCI-KRI:C:BKS:*': CarPosition.MIDDLE,
  // Matraman: middle both ways (unconfirmed)
  'KCI-MTR:C:MRI:*': CarPosition.MIDDLE,
  'KCI-MTR:C:JNG:*': CarPosition.MIDDLE,

  // Sudirman (rider report)
  'KCI-SUD:C:MRI:KCI-SUD:A': CarPosition.FRONT,
  'KCI-SUD:C:MRI:KCI-SUD:B': CarPosition.FRONT,
  'KCI-SUD:C:MRI:KCI-SUD:C': CarPosition.MIDDLE | CarPosition.BACK,
  'KCI-SUD:C:SUDB:KCI-SUD:A': CarPosition.MIDDLE | CarPosition.BACK,
  'KCI-SUD:C:SUDB:KCI-SUD:B': CarPosition.MIDDLE | CarPosition.BACK,
  'KCI-SUD:C:SUDB:KCI-SUD:C': CarPosition.FRONT | CarPosition.MIDDLE,

  // Setiabudi southbound to Exit A: escalators switch at 10:00 (rider report)
  'LRTJBDB-SET:BK:DKA:LRTJBDB-SET:A': [
    { from: '03:00', to: '10:00', mask: CarPosition.BACK },
    { from: '10:00', to: '03:00', mask: CarPosition.MIDDLE }
  ],
  // Dukuh Atas BSI: A and B front to middle, C back
  'LRTJBDB-DKA:BK:SET:LRTJBDB-DKA:A': CarPosition.FRONT | CarPosition.MIDDLE,
  'LRTJBDB-DKA:BK:SET:LRTJBDB-DKA:B': CarPosition.FRONT | CarPosition.MIDDLE,
  'LRTJBDB-DKA:BK:SET:LRTJBDB-DKA:C': CarPosition.BACK,
  'LRTJBDB-DKA:CB:SET:LRTJBDB-DKA:A': CarPosition.FRONT | CarPosition.MIDDLE,
  'LRTJBDB-DKA:CB:SET:LRTJBDB-DKA:B': CarPosition.FRONT | CarPosition.MIDDLE,
  'LRTJBDB-DKA:CB:SET:LRTJBDB-DKA:C': CarPosition.BACK,
  'LRTJBDB-SET:CB:DKA:LRTJBDB-SET:A': [
    { from: '03:00', to: '10:00', mask: CarPosition.BACK },
    { from: '10:00', to: '03:00', mask: CarPosition.MIDDLE }
  ]
}

/** Exit assumed for journeys ending here: the only one, or the busiest. */
export const DEFAULT_EXITS: Record<string, string> = {
  'LRTJBDB-SET': 'LRTJBDB-SET:A',
  'KCI-SUD': 'KCI-SUD:B', // the MRT Dukuh Atas side
  'LRTJBDB-DKA': 'LRTJBDB-DKA:B'
}

/**
 * Stations promoted into direction labels, keyed `${operator}:${stationCode}`. Score can't do this:
 * it is constant along a line.
 */
export const DIRECTION_LABEL_BOOST_STATIONS = new Set([
  'KCI:PSE',
  'KCI:KMT'
])

/**
 * Termini outside the topology, keyed `${operator}:${lineCode}:${destinationCode}`. `walkToward` is
 * the stand-in; `viaFromTripPrefix` splits loop sides by trip number.
 */
export interface OffTopologyProxy {
  walkToward: string
  viaFromTripPrefix?: { prefix: string, via: string, elseVia: string }
}

export const OFF_TOPOLOGY_TERMINUS_PROXIES: Record<string, OffTopologyProxy> = {
  // Late-night Cikarang trains divert to Jakarta Kota, outside the C topology.
  'KCI:C:JAKK': { walkToward: 'KPB', viaFromTripPrefix: { prefix: '6', via: 'PSE', elseVia: 'MRI' } }
}

/** Normalized boundFor to station code, for names the KCI feed mangles. */
export const BOUND_FOR_STATION_ALIASES: Record<string, string> = {
  jakartakota: 'JAKK',
  tanahabang: 'THB',
  tanjungpriuk: 'TPK',
  undefinedparungpanjang: 'PRP'
}

export interface LineDirection {
  name: string
  termini: string[]
  /** Require the departure to run through one of these stops. */
  through?: string[]
  /** Show only when the next train is this close, in minutes. */
  showWithinMinutes?: number
}

/** Hand-named directions per line, for compact cards. Unlisted lines show their termini. */
export const LINE_DIRECTIONS: Record<string, LineDirection[]> = {
  'KCI:A': [
    { name: 'Bandara Soekarno-Hatta', termini: ['Bandara Soekarno-Hatta'] },
    { name: 'Manggarai & Bogor', termini: ['BNI City', 'Manggarai', 'Bogor'] }
  ],
  'KCI:B': [
    { name: 'Jakarta Kota', termini: ['Jakarta Kota', 'Manggarai'] },
    { name: 'Bogor & Nambo', termini: ['Depok', 'Citayam', 'Bogor', 'Nambo'] }
  ],
  'KCI:R': [
    { name: 'Tanah Abang', termini: ['Tanah Abang'] },
    { name: 'Serpong, Parung Panjang & Rangkasbitung', termini: ['Serpong', 'Parung Panjang', 'Tigaraksa', 'Maja', 'Rangkasbitung'] }
  ],
  'KCI:T': [
    { name: 'Tangerang', termini: ['Tangerang'] },
    { name: 'Duri', termini: ['Duri'] }
  ],
  'KCI:TP': [
    { name: 'Tanjung Priok', termini: ['Tanjung Priok'] },
    { name: 'Jakarta Kota', termini: ['Jakarta Kota'] }
  ]
}

const C_EAST: LineDirection = { name: 'Bekasi & Cikarang', termini: ['Bekasi', 'Cikarang', 'Tambun'] }

/** Directions for loop lines, by station. Falls back to LINE_DIRECTIONS. */
export const LINE_DIRECTION_SECTIONS: Record<string, { stations: string[], directions: LineDirection[] }[]> = {
  'KCI:C': [
    {
      // The lollipop stick, plus Matraman
      stations: ['CKR', 'TLM', 'CIT', 'TB', 'BKST', 'BKS', 'KRI', 'CUK', 'KLDB', 'BUA', 'KLD', 'MTR'],
      directions: [
        { name: 'Kampung Bandan', termini: ['Kampung Bandan', 'Angke', 'Manggarai', 'Jakarta Kota'] },
        C_EAST
      ]
    },
    {
      stations: ['JNG'],
      directions: [
        { name: 'Manggarai & Kampung Bandan', termini: ['Kampung Bandan', 'Angke', 'Manggarai'], through: ['Manggarai'] },
        { name: 'Pasar Senen & Kampung Bandan', termini: ['Kampung Bandan', 'Jakarta Kota'], through: ['Pasar Senen', 'Kramat'] },
        C_EAST
      ]
    },
    {
      stations: ['MRI', 'SUD', 'SUDB', 'THB', 'DU'],
      directions: [
        { name: 'Kampung Bandan', termini: ['Kampung Bandan', 'Angke'] },
        { ...C_EAST, termini: [...C_EAST.termini, 'Manggarai'] }
      ]
    },
    {
      stations: ['AK', 'KPB', 'RJW'],
      directions: [
        { name: 'Manggarai, Bekasi & Cikarang', termini: [...C_EAST.termini, 'Manggarai'], through: ['Duri', 'Tanah Abang', 'Manggarai'] },
        { name: 'Pasar Senen, Bekasi & Cikarang', termini: C_EAST.termini, through: ['Pasar Senen', 'Kramat'] },
        // Half Racket, and Full Racket trips that end here
        { name: 'Kampung Bandan', termini: ['Kampung Bandan'] },
        { name: 'Jakarta Kota', termini: ['Jakarta Kota'], showWithinMinutes: 60 }
      ]
    },
    {
      stations: ['KMO', 'PSE', 'GST', 'KMT', 'POK'],
      directions: [
        { name: 'Kampung Bandan', termini: ['Kampung Bandan', 'Jakarta Kota'] },
        C_EAST
      ]
    }
  ]
}

/** Sponsors by exact display name. Never match by suffix: sponsor words are also place names. */
export const STATION_SPONSORS: Record<string, string> = {
  // MRT Jakarta
  'Lebak Bulus Bank Syariah Indonesia': 'Bank Syariah Indonesia',
  'Fatmawati Indomaret': 'Indomaret',
  'Cipete Raya TUKU': 'TUKU',
  'Blok A Visa': 'Visa',
  'Blok M BCA': 'BCA',
  'Senayan Mastercard': 'Mastercard',
  'Istora Mandiri': 'Mandiri',
  'Setiabudi Astra': 'Astra',
  'Dukuh Atas BNI': 'BNI',
  'Bundaran HI Bank Jakarta': 'Bank Jakarta',
  // TransJakarta
  'Bundaran HI ASTRA': 'ASTRA',
  'Petukangan D\'MASIV': 'D\'MASIV',
  'Setiabudi Integritas': 'Integritas',
  'Grogol Grab': 'Grab', // planned
  'Widya Chandra Telkomsel': 'Telkomsel',
  'Senayan Bank Jakarta': 'Bank Jakarta',
  'Swadarma ParagonCorp': 'ParagonCorp',
  'Senen TOYOTA Rangga': 'TOYOTA Rangga',
  'Pancoran bank bjb': 'bank bjb', // in the data, not on the roster
  // LRT Jakarta and LRT Jabodebek
  'Dukuh Atas Bank Syariah Indonesia': 'Bank Syariah Indonesia',
  'Kuningan Visa': 'Visa', // planned
  'Boulevard Utara Summarecon Mall': 'Summarecon Mall'
}

/** Lines listed last at a station, keyed `OPERATOR:STATION`. */
export const DEPRIORITIZED_LINES: Record<string, string[]> = {
  // Late-night and repositioning trips only
  'KCI:JAKK': ['KCI:C']
}

export function lineDirectionsAt(line: string, stationCode?: string): LineDirection[] {
  const section = stationCode ? LINE_DIRECTION_SECTIONS[line]?.find(s => s.stations.includes(stationCode)) : undefined
  return section?.directions ?? LINE_DIRECTIONS[line] ?? []
}

/** Loop direction by train-number prefix. 'along' follows the topology's order. Recheck on each gapeka. */
export type LoopRotation = 'along' | 'against'

export interface LoopTripRule {
  prefixes: string[]
  rotation?: LoopRotation
  odd?: LoopRotation
  even?: LoopRotation
}

export const LOOP_TRIP_ROTATIONS: Record<string, LoopTripRule[]> = {
  'KCI:C': [
    { prefixes: ['60'], rotation: 'along' },
    { prefixes: ['55'], rotation: 'against' },
    { prefixes: ['50', '51', '57'], odd: 'against', even: 'along' }
  ]
}

export function loopRotationOf(line: string, tripNumber: string | null): LoopRotation | null {
  if (!tripNumber) return null
  const rule = LOOP_TRIP_ROTATIONS[line]?.find(r => r.prefixes.some(prefix => tripNumber.startsWith(prefix)))
  if (!rule) return null
  if (rule.rotation) return rule.rotation
  const last = Number(tripNumber[tripNumber.length - 1])
  if (Number.isNaN(last)) return null
  return (last % 2 === 1 ? rule.odd : rule.even) ?? null
}

/** Trips that run on as N+1 mid-loop. Show the onward terminus at `showAt` stations. */
export interface ThroughRunning {
  station: string
  prefixes: string[]
  showAt: string[]
}

export const THROUGH_RUNNING: Record<string, ThroughRunning> = {
  'KCI:C': { station: 'KPB', prefixes: ['55', '60'], showAt: ['AK', 'RJW'] }
}

export * from './honeypot'
export * from './journey-key'
export * from './security-txt'
export { classifyUa } from './ua-class'
