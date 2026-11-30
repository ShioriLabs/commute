import type { Operator } from '@commute/constants'
import { TJ_TOPOLOGY } from './topology.tj'
import { withStationNumbers } from './topology.tj.numbers'
import { TJ_TOPOLOGY_OVERRIDES } from './topology.tj.overrides'
import { oneWayTurns } from '../../utils/edgeChain'

/*
 * Line topology — the single source of truth for the network graph.
 *
 * Built from the official KAI Commuter / MRT / LRT station codes (Wikipedia,
 * cross-checked against the live API station set, 2026-06-30). Drives two
 * generators:
 *   - generateStationCodesSQL.ts  -> backfills stationLines.stationNumber (`pos`)
 *   - generateEdgesSQL.ts         -> builds the `edges` adjacency + distance table
 *
 * `station` is the API station code (e.g. 'MRI'); the DB id is `${operator}-${station}`.
 * `pos` is the official per-line code (e.g. 'C13', 'b23', 'C11a').
 * `cumM` is the cumulative distance from the line origin, in METRES (to match
 * transfers.distance), where Wikipedia publishes it (KCI B/R/T/TP). Consecutive
 * stops with cumM on both ends get a real track distance (the difference);
 * without it, a traced segment from data/geometry; failing both, haversine
 * from station lat/lng.
 *
 * Special structures:
 *   - Cikarang (C) is a lollipop: a stick (Cikarang->Jatinegara) plus a loop branch
 *     from Jatinegara that closes back to it (`closeTo`).
 *   - Bogor (B) forks at Citayam into the Bogor and Nambo branches.
 *   - Soekarno-Hatta (A) is skip-stop: only its service stops are listed;
 *     consecutive pairs already span the skipped track.
 */

export interface Stop {
  station: string // API station code; DB id = `${operator}-${station}`
  pos: string // official per-line code -> stationLines.stationNumber
  cumM?: number // cumulative METRES from origin (real track distance) where known
  /*
   * Announced but not yet open. Such stops belong to the line for display (the
   * line page draws the full route), but must NOT become part of the graph:
   * generateEdgesSQL skips any adjacency touching one, so the router can never
   * route over track that doesn't exist. Drop the flag when service starts.
   */
  unbuilt?: boolean
  /*
   * Served in ONE travel direction only; the other direction runs through the
   * stop without calling. 'forward' is the order of the list the stop sits in
   * (`path`, or a branch's `path` from its junction to its `closeTo`).
   *
   * generateEdgesSQL emits such a list as directed edges and bridges the
   * unserved direction straight past the stop, so the graph itself says where a
   * rider can board and alight — nothing downstream needs a side rule. That
   * matters beyond the router: generateTrips validates every timetabled hop
   * against `edges`, and a southbound train's real KMO -> GST hop only exists
   * as an edge because of this.
   *
   * KCI-PSE (Pasar Senen, C loop) is the case that needed it: only KPB-bound
   * trains call there (GST -> PSE -> KMO), and the loop is a branch, where
   * `pathReverse` cannot reach. It replaced ENDPOINT_RESTRICTIONS, whose alight
   * rule pointed the wrong way — it forbade alighting from GST, the one
   * direction that actually serves the stop.
   *
   * `pathReverse` stays the tool for a vehicle that takes a different STREET
   * each way; this is for one track with a stop served one way.
   */
  serves?: 'forward' | 'reverse'
  /*
   * Built and on the line, but NEITHER direction calls: trains run straight
   * through. Unlike `unbuilt` the track is open, so the stops either side are
   * bridged by one hop priced over it (see edgeChain.ts) instead of severed.
   * The stop keeps its place in `path` for display and station numbering.
   *
   * LRTJ S08-S10 are the case: the 17 Sep 2026 poster marks all three "Ls."
   * (melintas langsung). Their stations are also searchable = 0 in D1, since a
   * picker entry with no edges can only ever return "no route".
   */
  passThrough?: boolean
}

export interface Branch {
  fromStation: string // junction station (must appear in the main path)
  path: Stop[]
  closeTo?: string // if set, the branch tail edges back here (loop closure)
}

export interface LineTopology {
  operator: Operator
  lineCode: string
  path: Stop[] // consecutive stops => edges
  branches?: Branch[]
  /*
   * Reverse-direction stop sequence, present ONLY when the reverse direction is
   * not the mirror of `path` (asymmetric corridors — e.g. TJ Koridor 1, where
   * Kejagung is served Blok M-bound only while ASEAN/Kali Besar/Museum Sejarah
   * are served Kota-bound only). When absent, generateEdgesSQL mirrors `path`.
   * When present, the generator emits forward-only edges from `path` and
   * reverse-only edges from `pathReverse` (no mirroring). Display/derivation
   * consumers (line pages, headsigns, direction grouping) read `path` only;
   * the router graph + interlining are the reverse-aware consumers.
   */
  pathReverse?: Stop[]
}

/*
 * Schedule-derived stationLines rows that are NOT real stops and should be
 * pruned. The Soekarno-Hatta (A) line runs the Duri–Batu Ceper Tangerang track
 * but only stops at Batu Ceper; these four are passed through, not served.
 * (Jakarta Kota on C is deliberately NOT here — those late-night terminating
 * workings are real; see the Cikarang note below.)
 */
export const BOGUS_MEMBERSHIPS: { operator: Operator, station: string, lineCode: string }[] = [
  { operator: 'KCI', station: 'KDS', lineCode: 'A' }, // Kalideres
  { operator: 'KCI', station: 'PI', lineCode: 'A' }, // Poris
  { operator: 'KCI', station: 'PSG', lineCode: 'A' }, // Pesing
  { operator: 'KCI', station: 'TKO', lineCode: 'A' } // Taman Kota
]

/*
 * TransJakarta stationLines that are reroute / wrong-line artifacts, as
 * `lineCode|stationCode`. The GTFS feed carries detour trip patterns alongside
 * the normal ones, and the importer turns every pattern into memberships, so
 * these come back on every feed refresh unless filtered. Reviewed by hand
 * 2026-07-20; read by generateTJSQL (never emits them), generatePruneStationLinesSQL
 * (deletes them) and generateRouteSnapshot (refuses to freeze a network that
 * still has them). The 2026-11 refresh re-inserted all of them because none of
 * those guards existed yet.
 *
 *   Koridor 1 western protest-day reroute (the nine): Petamburan, Rawa Barat,
 *     Tarakan, Kota Bambu (N/S), Kemanggisan (N/S), Pasar Santa, Tomang Raya.
 *   4  Bermis            — actually a Koridor 2 halte
 *   5C/7F Gambir/Istiqlal — Koridor 2 haltes
 *   6V Kejaksaan Agung    — no normal K6V pass
 *   (8 Grogol/Roxy was here until 2026-11-24: ward shows 26-37 line-8 buses
 *   through them every WEEKDAY, so it is real service again and was restored.)
 *   1  Gerbang Pemuda (B/T) — a 5-hour "via Gerbang Pemuda" detour
 *
 * NOT listed (kept as real service / topology gaps to fix in the topology, never
 * prune): 3 Monas; 4/4D Simpang Pramuka + Halte Manggarai Temporer B-codes; 4
 * Simpang Pramuka (H00181P, a K4 topology gap); 6A/6B Kebon Sirih; 9A Tanjung
 * Duren; 13 Puri Beta 2. Add a pair only once confirmed an artifact.
 */
export const TJ_REROUTE_ARTIFACTS: ReadonlySet<string> = new Set([
  '1|H00036C', '1|H00192P', '1|H00201P', '1|H00204S', '1|H00209S', // K1 reroute…
  '1|H00220S', '1|H00224S', '1|H00249P', '1|H00250P', //            …(nine total)
  '4|H00011P', // Bermis
  '5C|H00058P', '5C|H00078P', // Gambir, Istiqlal
  '6V|H00266P', // Kejaksaan Agung
  '7F|H00058P', '7F|H00078P', // Gambir, Istiqlal
  // Added 2026-11-24: "Kota/Blok M via Gerbang Pemuda", one pattern each way,
  // 5 hours, ~1% of K1 service. The other 2026-11 stale rows run all day as
  // real "via"/short-turn variants and are deliberately kept.
  '1|H00218S', '1|H00219S', // Gerbang Pemuda Arah Barat / Timur
  /*
   * Added 2026-11-24 from ward (apps/ward) vehicle logs, 29 Sep to 13 Oct 2026:
   * every pair below had ZERO buses of that line naming the stop as their next
   * stop in 15 days, although the GTFS feed lists it as a regular all-day
   * pattern. Mid-route stops only: ward never reports a terminus as a next stop,
   * so a zero there proves nothing (5C at PGC is kept for that reason).
   *   3  Juanda, Pecenongan — Harmoni closed for MRT phase 2; line 3 now turns
   *      at Monas via Petojo (user + ward). Restore if Harmoni reopens.
   *   2A Gambir, Istiqlal, Juanda, Pecenongan — feed's "via Juanda", never seen
   *   3F/9C Rawa Barat
   *   6A on the Semanggi side, 6B on the Kuningan side — ward shows 6A runs via
   *      Kuningan and 6B via Semanggi; the feed's crossover patterns never ran
   *   1  Petojo — "via Cideng", 2 bus-days of 1,121
   */
  '3|H00092P', '3|H00155P', // Juanda, Pecenongan
  '2A|H00058P', '2A|H00078P', '2A|H00092P', '2A|H00155P', // Gambir, Istiqlal, Juanda, Pecenongan
  '3F|H00192P', '9C|H00192P', // Rawa Barat
  '6A|H00047P', '6A|H00099P', '6A|H00120S', '6A|H00251P', // Dukuh Atas, Karet, Widya Chandra Timur, Tosari
  '6B|H00043P', '6B|H00069P', '6B|H00098P', '6B|H00114P', // Kuningan, Rasuna Said, Karet Kuningan, Kuningan Madya
  '6B|H00115P', '6B|H00154P', '6B|H00215P', // Underpass Kuningan, Patra Kuningan, Setiabudi Integritas
  '1|H00170P' // Petojo
])

/*
 * Stops that are on a line's path but are not interchanges, so the interchange
 * count behind direction labels skips them.
 *
 * KA Bandara (A) calls at Bogor and Depok Baru on a few runs from 2026-12-01.
 * It is a gated airport train, not a second line a rider changes to there, and
 * counting it made Depok Baru read as an interchange: the cityward label at
 * Citayam became "Depok / Depok Baru / Jakarta Kota" instead of naming
 * Manggarai, the real interchange.
 */
export const NON_INTERCHANGE_MEMBERSHIPS: { operator: Operator, station: string, lineCode: string }[] = [
  { operator: 'KCI', station: 'BOO', lineCode: 'A' }, // Bogor
  { operator: 'KCI', station: 'DPB', lineCode: 'A' } // Depok Baru
]

/*
 * Turns that stay on one line but change vehicle.
 *
 * The Cikarang line is a lollipop: a stick running in to Jatinegara, and a loop
 * that leaves Jatinegara and closes back onto it (see the TOPOLOGY entry below,
 * positions C01-C14 for the loop and C15-C26 for the stick). Line code alone
 * cannot tell the two apart, so the planner happily rode MTR -> JNG -> POK as a
 * single train — which would mean going round the loop and immediately starting
 * round it again. A service reaching Jatinegara off the loop leaves down the
 * stick instead, so the rider changes trains there.
 *
 * The effect was not a mislabelled leg but a missing option: Sudirman ->
 * Kemayoran through Jatinegara is 12.2km and scored one boarding, so it
 * dominated the genuine one-seat ride the other way round the loop (via Kampung
 * Bandan, 14.3km) and that journey was never offered at all. 66 of the 210
 * routable loop-internal pairs were affected.
 *
 * NOT a ban — riding through the break is a real trip, and between the two ends
 * of the loop it is usually the only sensible one. It just costs a boarding, so
 * both it and the long way round survive as a genuine choice.
 *
 * Only the loop-to-loop turn is a break. Stick-to-loop (KLD -> JNG -> POK) is
 * ordinary through-running: a Cikarang train runs in and continues onto the
 * loop as one service, and charging it a boarding would be its own bug.
 */
type ServiceBreakCodes = { operator: Operator, lineCode: string, via: string, from: string, to: string }

const LOOP_CLOSURE_BREAKS: ServiceBreakCodes[] = [
  { operator: 'KCI', lineCode: 'C', via: 'JNG', from: 'MTR', to: 'POK' },
  { operator: 'KCI', lineCode: 'C', via: 'JNG', from: 'POK', to: 'MTR' }
]

// TJ poster corrections (topology.tj.overrides.ts) replace the same-lineCode
// GTFS-derived entries from topology.tj.ts, matched by lineCode. Official halte
// numbers are stamped on last so they apply to generated and override corridors
// alike — neither source file carries `pos`.
const TJ_MERGED: LineTopology[] = (() => {
  const byCode = new Map(TJ_TOPOLOGY.map(t => [t.lineCode, t]))
  for (const o of TJ_TOPOLOGY_OVERRIDES) byCode.set(o.lineCode, o)
  return [...byCode.values()].map(withStationNumbers)
})()

export const TOPOLOGY: LineTopology[] = [
  // ── KCI Cikarang (loop / lollipop) ───────────────────────────────────────
  // Stick Cikarang->Jatinegara, then the central-Jakarta loop off Jatinegara.
  // Jakarta Kota is intentionally absent from the routable line. It's not a
  // regular Cikarang stop, but 1-2 late-night workings divert from Kampung
  // Bandan to terminate at Jakarta Kota (which is why the schedule-derived
  // KCI-JAKK-C stationLines row legitimately exists). Excluded so trip planning
  // never routes a passenger via a once-nightly train.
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

  // ── KCI Bogor (forks at Citayam into Bogor + Nambo) ──────────────────────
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

  // ── KCI Rangkasbitung ────────────────────────────────────────────────────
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

  // ── KCI Tangerang ────────────────────────────────────────────────────────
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

  // ── KCI Tanjung Priok ────────────────────────────────────────────────────
  {
    operator: 'KCI',
    lineCode: 'TP',
    path: [
      { station: 'JAKK', pos: 'TP01', cumM: 0 },
      { station: 'KPB', pos: 'TP02', cumM: 1364 },
      { station: 'AC', pos: 'TP03', cumM: 3549 },
      { station: 'JIS', pos: 'TP04' }, // cumM uncertain -> haversine
      { station: 'TPK', pos: 'TP05' }
    ]
  },

  // ── KCI Soekarno-Hatta (skip-stop) ───────────────────────────────────────
  {
    operator: 'KCI',
    lineCode: 'A',
    path: [
      // GAPEKA 2026 (from 2026-12-01): some runs start at Bogor and stop only at
      // Depok Baru before Manggarai, the rest of the Bogor line is run through.
      // A0X / A0Y are PLACEHOLDERS: KCI has not published numbers for the two
      // new stops, so MRI..BST keep their existing A01..A06 (matching
      // stationLines). Replace both here and in stationLines once published.
      { station: 'BOO', pos: 'A0X' },
      { station: 'DPB', pos: 'A0Y' },
      { station: 'MRI', pos: 'A01' },
      { station: 'SUDB', pos: 'A02' },
      { station: 'DU', pos: 'A03' },
      { station: 'RW', pos: 'A04' },
      { station: 'BPR', pos: 'A05' },
      // Hand-added: absent from the kci.id station feed, see
      // db/scripts/kci_bst_station_insert.sql.
      { station: 'BST', pos: 'A06' }
    ]
  },

  /*
   * ── Kalayang Bandara (Soekarno-Hatta airport people-mover) ───────────────
   *
   * Transcribed from the FDTJ artwork sent to InJourney (skytrain/, dated
   * 19 Feb 25). Runs T1 -> Stasiun KA Bandara -> T2 -> T3 and back, free, on a
   * 13-minute headway.
   *
   * APCGK-SHIA is NOT the same stop as KCI-BST: SHIA is the skytrain's own
   * platform and BST is where the KA Bandara train berths. They sit in one
   * building but are ~500 m of walking apart, joined by a transfer — which is
   * what the old "SHIA/A06 not yet in DB" note in this file was really
   * describing. SHIA is a station on THIS line, not a sixth stop on KCI's A.
   */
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

  // ── MRT Jakarta North-South ──────────────────────────────────────────────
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

  // ── LRT Jakarta (Velodrome–Pegangsaan Dua) ───────────────────────────────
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
      // Phase 1B (Velodrome -> Manggarai), in revenue service 2026-08-26.
      // KYM and MAT are misnomers: the names were reshuffled shortly before
      // opening, so S09 is now Matraman and S10 is Proklamasi (Kayu Manis is
      // not on the line). The codes stay because they key stations.id, edges,
      // stationLines and the map points, and the stops themselves did not move.
      // Read the name from the DB, never from the code here.
      // S09 and S10 are passed through without calling: the stations are not
      // open (entrance stairs unfinished). Pramuka (S08) opened 2026-11-11.
      // The 17 Sep 2026 poster uses its own initials: PRM = PKA, MAT = KYM,
      // PKM = MAT.
      { station: 'RWM', pos: 'S07' },
      { station: 'PKA', pos: 'S08' },
      { station: 'KYM', pos: 'S09', passThrough: true }, // Matraman
      { station: 'MAT', pos: 'S10', passThrough: true }, // Proklamasi
      { station: 'MGI', pos: 'S11' }
    ]
  },

  // ── LRT Jabodebek Bekasi (shares DKA..CWG trunk with Cibubur) ────────────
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

  // ── LRT Jabodebek Cibubur ────────────────────────────────────────────────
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
  // ── TransJakarta BRT corridors (generated; see topology.tj.ts) ────────────
  ...TJ_MERGED
]

/*
 * Every turn that stays on one line but changes vehicle: the hand-written
 * loop closure above, plus the U-turns each `Stop.serves` stop creates (see
 * oneWayTurns). Derived rather than listed so marking a stop one-way can never
 * leave the planner reading an out-and-back as a single train.
 */
export const SERVICE_BREAKS: ServiceBreakCodes[] = [
  ...LOOP_CLOSURE_BREAKS,
  ...TOPOLOGY.flatMap(line => oneWayTurns(line).map(turn => ({ operator: line.operator, lineCode: line.lineCode, ...turn })))
]
