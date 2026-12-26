import type { Operator } from '@commute/constants'
import { TJ_TOPOLOGY } from './topology.tj'
import { withStationNumbers } from './topology.tj.numbers'
import { TJ_TOPOLOGY_OVERRIDES } from './topology.tj.overrides'
import { oneWayTurns } from '../../utils/edgeChain'

// Line topology, the source of truth for the network graph. Drives generateStationCodesSQL.ts and
// generateEdgesSQL.ts.

export interface Stop {
  station: string // API station code
  pos: string // official per-line code
  cumM?: number // cumulative metres from the origin, where known
  /** Announced but not open. Shown on the line page, never routed. Drop when service starts. */
  unbuilt?: boolean
  /**
   * Served one way only; the other direction runs through. 'forward' is the order of the list the
   * stop sits in. Use `pathReverse` when a vehicle takes another street.
   */
  serves?: 'forward' | 'reverse'
  /** Built, but no train calls. Bridge it with one hop, unlike `unbuilt`. */
  passThrough?: boolean
}

export interface Branch {
  fromStation: string // junction station (must appear in the main path)
  path: Stop[]
  closeTo?: string // loop closure: the branch tail edges back here
}

export interface LineTopology {
  operator: Operator
  lineCode: string
  path: Stop[] // consecutive stops => edges
  branches?: Branch[]
  /** Reverse stop order, only when it isn't the mirror of `path`. Display code reads `path` alone. */
  pathReverse?: Stop[]
}

/** Schedule-derived rows that aren't real stops: line A passes these without calling. */
export const BOGUS_MEMBERSHIPS: { operator: Operator, station: string, lineCode: string }[] = [
  { operator: 'KCI', station: 'KDS', lineCode: 'A' }, // Kalideres
  { operator: 'KCI', station: 'PI', lineCode: 'A' }, // Poris
  { operator: 'KCI', station: 'PSG', lineCode: 'A' }, // Pesing
  { operator: 'KCI', station: 'TKO', lineCode: 'A' } // Taman Kota
]

/**
 * Reroute and wrong-line rows the GTFS feed keeps bringing back, as `lineCode|stationCode`. Add a
 * pair only once confirmed.
 */
export const TJ_REROUTE_ARTIFACTS: ReadonlySet<string> = new Set([
  '1|H00036C', '1|H00192P', '1|H00201P', '1|H00204S', '1|H00209S', // K1 reroute…
  '1|H00220S', '1|H00224S', '1|H00249P', '1|H00250P', // …(nine total)
  '4|H00011P', // Bermis
  '5C|H00058P', '5C|H00078P', // Gambir, Istiqlal
  '6V|H00266P', // Kejaksaan Agung
  '7F|H00058P', '7F|H00078P', // Gambir, Istiqlal
  // A 5-hour detour, about 1% of K1 service.
  '1|H00218S', '1|H00219S', // Gerbang Pemuda Arah Barat / Timur
  // Never seen in ward's logs, 29 Sep to 13 Oct 2026. Ward can't rule out a terminus. Restore line
  // 3 if Harmoni reopens.
  '3|H00092P', '3|H00155P', // Juanda, Pecenongan
  '2A|H00058P', '2A|H00078P', '2A|H00092P', '2A|H00155P', // Gambir, Istiqlal, Juanda, Pecenongan
  '3F|H00192P', '9C|H00192P', // Rawa Barat
  '6A|H00047P', '6A|H00099P', '6A|H00120S', '6A|H00251P', // Dukuh Atas, Karet, Widya Chandra Timur, Tosari
  '6B|H00043P', '6B|H00069P', '6B|H00098P', '6B|H00114P', // Kuningan, Rasuna Said, Karet Kuningan, Kuningan Madya
  '6B|H00115P', '6B|H00154P', '6B|H00215P', // Underpass Kuningan, Patra Kuningan, Setiabudi Integritas
  '1|H00170P' // Petojo
])

/** Stops the interchange count skips. A few KA Bandara runs call here, but it isn't a line to change to. */
export const NON_INTERCHANGE_MEMBERSHIPS: { operator: Operator, station: string, lineCode: string }[] = [
  { operator: 'KCI', station: 'BOO', lineCode: 'A' }, // Bogor
  { operator: 'KCI', station: 'DPB', lineCode: 'A' } // Depok Baru
]

/**
 * Turns that stay on one line but change trains. On the Cikarang loop, going round past Jatinegara
 * costs a boarding; stick to loop does not.
 */
type ServiceBreakCodes = { operator: Operator, lineCode: string, via: string, from: string, to: string }

const LOOP_CLOSURE_BREAKS: ServiceBreakCodes[] = [
  { operator: 'KCI', lineCode: 'C', via: 'JNG', from: 'MTR', to: 'POK' },
  { operator: 'KCI', lineCode: 'C', via: 'JNG', from: 'POK', to: 'MTR' }
]

/** Swap in the poster corrections, then stamp halte numbers on all corridors. */
const TJ_MERGED: LineTopology[] = (() => {
  const byCode = new Map(TJ_TOPOLOGY.map(t => [t.lineCode, t]))
  for (const o of TJ_TOPOLOGY_OVERRIDES) byCode.set(o.lineCode, o)
  return [...byCode.values()].map(withStationNumbers)
})()

export const TOPOLOGY: LineTopology[] = [
  // KCI Cikarang: a stick to Jatinegara, then a loop. Leave Jakarta Kota out; only a few late-night
  // trains go there.
  {
    operator: 'KCI',
    lineCode: 'C',
    path: [
      { station: 'CKR', pos: 'C26' },
      { station: 'TLM', pos: 'C25' },
      { station: 'CIT', pos: 'C24' },
      { station: 'TB', pos: 'C23' },
      { station: 'BKST', pos: 'C22' },
      { station: 'BKS', pos: 'C21' },
      { station: 'KRI', pos: 'C20' },
      { station: 'CUK', pos: 'C19' },
      { station: 'KLDB', pos: 'C18' },
      { station: 'BUA', pos: 'C17' },
      { station: 'KLD', pos: 'C16' },
      { station: 'JNG', pos: 'C15' }
    ],
    branches: [
      {
        fromStation: 'JNG',
        closeTo: 'JNG',
        path: [
          { station: 'POK', pos: 'C01' },
          { station: 'KMT', pos: 'C02' },
          { station: 'GST', pos: 'C03' },
          { station: 'PSE', pos: 'C04', serves: 'forward' },
          { station: 'KMO', pos: 'C05' },
          { station: 'RJW', pos: 'C06' },
          { station: 'KPB', pos: 'C07' },
          { station: 'AK', pos: 'C08' },
          { station: 'DU', pos: 'C09' },
          { station: 'THB', pos: 'C10' },
          { station: 'SUDB', pos: 'C11' },
          { station: 'SUD', pos: 'C12' },
          { station: 'MRI', pos: 'C13' },
          { station: 'MTR', pos: 'C14' }
        ]
      }
    ]
  },

  // KCI Bogor (forks at Citayam)
  {
    operator: 'KCI',
    lineCode: 'B',
    path: [
      { station: 'JAKK', pos: 'B01', cumM: 0 },
      { station: 'JAY', pos: 'B02' },
      { station: 'MGB', pos: 'B03' },
      { station: 'SW', pos: 'B04' },
      { station: 'JUA', pos: 'B05' },
      { station: 'GDD', pos: 'B07' }, // B06 Gambir not yet served
      { station: 'CKI', pos: 'B08' },
      { station: 'MRI', pos: 'B09', cumM: 10700 },
      { station: 'TEB', pos: 'B10', cumM: 13300 },
      { station: 'CW', pos: 'B11', cumM: 14600 },
      { station: 'DRN', pos: 'B12', cumM: 16000 },
      { station: 'PSMB', pos: 'B13', cumM: 17500 },
      { station: 'PSM', pos: 'B14', cumM: 19200 },
      { station: 'TNT', pos: 'B15', cumM: 22200 },
      { station: 'LNA', pos: 'B16', cumM: 24800 },
      { station: 'UP', pos: 'B17', cumM: 25800 },
      { station: 'UI', pos: 'B18', cumM: 28000 },
      { station: 'POC', pos: 'B19', cumM: 29100 },
      { station: 'DPB', pos: 'B20', cumM: 31600 },
      { station: 'DP', pos: 'B21', cumM: 33300 },
      { station: 'CTA', pos: 'B22', cumM: 38300 }
    ],
    branches: [
      {
        fromStation: 'CTA',
        path: [
          { station: 'BJD', pos: 'B23', cumM: 43500 },
          { station: 'CLT', pos: 'B24', cumM: 47800 }, // B25 Sukaresmi planned
          { station: 'BOO', pos: 'B26', cumM: 54800 }
        ]
      },
      {
        fromStation: 'CTA',
        path: [
          { station: 'PDRG', pos: 'b23', cumM: 41500 },
          { station: 'CBN', pos: 'b24', cumM: 44700 }, // b25 Gunung Putri planned
          { station: 'NMO', pos: 'b26', cumM: 51000 }
        ]
      }
    ]
  },

  // KCI Rangkasbitung
  {
    operator: 'KCI',
    lineCode: 'R',
    path: [
      { station: 'THB', pos: 'R01', cumM: 0 },
      { station: 'PLM', pos: 'R02', cumM: 3191 },
      { station: 'KBY', pos: 'R03', cumM: 6928 },
      { station: 'PDJ', pos: 'R04', cumM: 13146 },
      { station: 'JMU', pos: 'R05', cumM: 15325 },
      { station: 'SDM', pos: 'R06', cumM: 17299 },
      { station: 'RU', pos: 'R07', cumM: 21865 },
      { station: 'SRP', pos: 'R08', cumM: 24278 },
      { station: 'CSK', pos: 'R09', cumM: 26062 },
      { station: 'CC', pos: 'R10', cumM: 28581 },
      { station: 'JTK', pos: 'R11' }, // opened Jan 2026, cumM n/a
      { station: 'PRP', pos: 'R12', cumM: 34549 },
      { station: 'CJT', pos: 'R14', cumM: 41574 }, // R13 Parayasa planned
      { station: 'DAR', pos: 'R15', cumM: 44249 },
      { station: 'TEJ', pos: 'R16', cumM: 48151 },
      { station: 'TGS', pos: 'R18', cumM: 51125 }, // R17 Tigaraksa Podomoro planned
      { station: 'CKY', pos: 'R19', cumM: 53776 },
      { station: 'MJ', pos: 'R20', cumM: 55629 },
      { station: 'CTR', pos: 'R21' }, // cumM n/a
      { station: 'RK', pos: 'R22', cumM: 72769 }
    ]
  },

  // KCI Tangerang
  {
    operator: 'KCI',
    lineCode: 'T',
    path: [
      { station: 'DU', pos: 'T01', cumM: 0 },
      { station: 'GGL', pos: 'T02', cumM: 1700 },
      { station: 'PSG', pos: 'T03', cumM: 3736 },
      { station: 'TKO', pos: 'T04', cumM: 5250 },
      { station: 'BOI', pos: 'T05', cumM: 7684 },
      { station: 'RW', pos: 'T06', cumM: 8836 },
      { station: 'KDS', pos: 'T07', cumM: 11340 },
      { station: 'PI', pos: 'T08', cumM: 13888 },
      { station: 'BPR', pos: 'T09', cumM: 15688 },
      { station: 'TTI', pos: 'T10', cumM: 17688 },
      { station: 'TNG', pos: 'T11', cumM: 19297 }
    ]
  },

  // KCI Tanjung Priok
  {
    operator: 'KCI',
    lineCode: 'TP',
    path: [
      { station: 'JAKK', pos: 'TP01', cumM: 0 },
      { station: 'KPB', pos: 'TP02', cumM: 1364 },
      { station: 'AC', pos: 'TP03', cumM: 3549 },
      { station: 'JIS', pos: 'TP04' }, // cumM uncertain
      { station: 'TPK', pos: 'TP05' }
    ]
  },

  // KCI Soekarno-Hatta (skip-stop)
  {
    operator: 'KCI',
    lineCode: 'A',
    path: [
      // From 2026-12-01, some runs start at Bogor and call only at Depok Baru before Manggarai.
      { station: 'BOO', pos: 'AB02' },
      { station: 'DPB', pos: 'AB01' },
      { station: 'MRI', pos: 'A01' },
      { station: 'SUDB', pos: 'A02' },
      { station: 'DU', pos: 'A03' },
      { station: 'RW', pos: 'A04' },
      { station: 'BPR', pos: 'A05' },
      // Missing from the kci.id feed. See db/scripts/kci_bst_station_insert.sql.
      { station: 'BST', pos: 'A06' }
    ]
  },

  // Kalayang Bandara. APCGK-SHIA and KCI-BST are separate stops, joined by a transfer.
  {
    operator: 'APCGK',
    lineCode: 'KLB',
    path: [
      { station: 'T1', pos: 'K01' },
      { station: 'SHIA', pos: 'K02' },
      { station: 'T2', pos: 'K03' },
      { station: 'T3', pos: 'K04' }
    ]
  },

  // MRT Jakarta North-South
  {
    operator: 'MRTJ',
    lineCode: 'M',
    path: [
      { station: 'LBB', pos: 'M01' },
      { station: 'FTM', pos: 'M02' },
      { station: 'CPR', pos: 'M03' },
      { station: 'HJN', pos: 'M04' },
      { station: 'BLA', pos: 'M05' },
      { station: 'BLM', pos: 'M06' },
      { station: 'SSM', pos: 'M07' },
      { station: 'SNY', pos: 'M08' },
      { station: 'IST', pos: 'M09' },
      { station: 'BNH', pos: 'M10' },
      { station: 'STB', pos: 'M11' },
      { station: 'DKA', pos: 'M12' },
      { station: 'BHI', pos: 'M13' }
    ]
  },

  // LRT Jakarta
  {
    operator: 'LRTJ',
    lineCode: 'S',
    path: [
      { station: 'PGD', pos: 'S01' },
      { station: 'BVU', pos: 'S02' },
      { station: 'BVS', pos: 'S03' },
      { station: 'PUM', pos: 'S04' },
      { station: 'EQS', pos: 'S05' },
      { station: 'VEL', pos: 'S06' },
      // Phase 1B. KYM is now Matraman and MAT is Proklamasi; keep the codes, since ids depend on
      // them. Neither is open yet.
      { station: 'RWM', pos: 'S07' },
      { station: 'PKA', pos: 'S08' },
      { station: 'KYM', pos: 'S09', passThrough: true }, // Matraman
      { station: 'MAT', pos: 'S10', passThrough: true }, // Proklamasi
      { station: 'MGI', pos: 'S11' }
    ]
  },

  // LRT Jabodebek Bekasi (shares DKA..CWG with Cibubur)
  {
    operator: 'LRTJBDB',
    lineCode: 'BK',
    path: [
      { station: 'DKA', pos: 'BK01' },
      { station: 'SET', pos: 'BK02' },
      { station: 'RAS', pos: 'BK03' },
      { station: 'KUA', pos: 'BK04' },
      { station: 'PAN', pos: 'BK05' },
      { station: 'CKK', pos: 'BK06' },
      { station: 'CIL', pos: 'BK07' },
      { station: 'CWG', pos: 'BK08' },
      { station: 'HAL', pos: 'BK09' },
      { station: 'JBU', pos: 'BK10' },
      { station: 'CK1', pos: 'BK11' },
      { station: 'CK2', pos: 'BK12' },
      { station: 'BEK', pos: 'BK13' },
      { station: 'JTM', pos: 'BK14' }
    ]
  },

  // LRT Jabodebek Cibubur
  {
    operator: 'LRTJBDB',
    lineCode: 'CB',
    path: [
      { station: 'DKA', pos: 'CB01' },
      { station: 'SET', pos: 'CB02' },
      { station: 'RAS', pos: 'CB03' },
      { station: 'KUA', pos: 'CB04' },
      { station: 'PAN', pos: 'CB05' },
      { station: 'CKK', pos: 'CB06' },
      { station: 'CIL', pos: 'CB07' },
      { station: 'CWG', pos: 'CB08' },
      { station: 'TMI', pos: 'CB09' },
      { station: 'KAM', pos: 'CB10' },
      { station: 'CRC', pos: 'CB11' },
      { station: 'HAR', pos: 'CB12' }
    ]
  },
  // TransJakarta BRT corridors. See topology.tj.ts.
  ...TJ_MERGED
]

/** Every same-line change of vehicle. Derive the one-way turns, so none is missed. */
export const SERVICE_BREAKS: ServiceBreakCodes[] = [
  ...LOOP_CLOSURE_BREAKS,
  ...TOPOLOGY.flatMap(line => oneWayTurns(line).map(turn => ({ operator: line.operator, lineCode: line.lineCode, ...turn })))
]
