import * as v from 'valibot'
import { LineKeySchema, OperatorCodeSchema } from './common'
import { ExitRefSchema } from './station'

export const FareStationSchema = v.pipe(
  v.object({
    id: v.pipe(v.string(), v.metadata({ examples: ['KCI-SUD'] })),
    name: v.pipe(v.string(), v.metadata({ examples: ['Sudirman'] })),
    /*
     * Populated only by /_internal/trips for Android trip mode so routing-only
     * haltes (absent from /stations) can be matched against location fixes.
     * Omitted when the station row has no coordinates.
     */
    latitude: v.pipe(
      v.optional(v.number()),
      v.description('Lintang stasiun. Cuma ada kalau koordinat stasiunnya kami punya.'),
      v.metadata({ examples: [-6.2026] })
    ),
    longitude: v.pipe(
      v.optional(v.number()),
      v.description('Bujur stasiun. Cuma ada kalau koordinat stasiunnya kami punya.'),
      v.metadata({ examples: [106.8233] })
    )
  }),
  v.title('FareStation'),
  v.description('Stasiun di dalam hasil pencarian tarif.'),
  v.metadata({ ref: 'FareStation' })
)

export const LineRefSchema = v.pipe(
  v.object({
    line: LineKeySchema,
    headsign: v.pipe(
      v.nullable(v.string()),
      v.description('Stasiun akhir yang dituju perjalanan ini.')
    )
  }),
  v.title('FareLineRef'),
  v.description('Lin yang dipakai di satu tahap perjalanan.'),
  v.metadata({ ref: 'FareLineRef' })
)

export const LegDepartureSchema = v.pipe(
  v.object({
    departureAt: v.pipe(v.string(), v.description('Jam berangkat dari stasiun naik.')),
    arrivalAt: v.pipe(v.string(), v.description('Jam tiba di stasiun turun.')),
    tripId: v.pipe(v.string(), v.description('Penanda perjalanan kendaraan ini. Jangan diurai, cuma buat membandingkan.')),
    // May differ from the leg's own line on a trunk two lines share.
    line: LineKeySchema,
    headsign: v.pipe(
      v.optional(v.string()),
      v.description('Stasiun akhir yang dituju kendaraan ini, kalau jadwalnya mencantumkan.')
    ),
    /*
     * For transfers across a level crossing, gate closure depends on train
     * timing instead of walk duration alone. Any arrival on the previous timed
     * ride at or before this time connects to this departure.
     */
    connectBy: v.pipe(
      v.optional(v.string()),
      v.description('Paling telat jam berapa kendaraan di tahap naik sebelumnya harus sampai supaya kendaraan ini masih kekejar. Cuma ada di perpindahan yang lewat perlintasan rel di dalam stasiun, yang buka tutupnya tergantung kereta yang lewat. Kalau ada, pakai ini, bukan `minChangeS`.')
    )
  }),
  v.title('FareLegDeparture'),
  v.description('Satu kendaraan yang melayani seluruh tahap, dari stasiun naik sampai stasiun turun, sesuai jadwal resmi.'),
  v.metadata({ ref: 'FareLegDeparture' })
)

export const JourneyDepartureSchema = v.pipe(
  v.object({
    departureAt: v.pipe(v.string(), v.description('Jam berangkat kendaraan pertama.')),
    arrivalAt: v.pipe(
      v.optional(v.string()),
      v.description('Jam sampai tujuan. Cuma ada kalau semua tahap naik kendaraannya punya jadwal.')
    )
  }),
  v.title('FareJourneyDeparture'),
  v.description('Keberangkatan lain dari rute yang sama.'),
  v.metadata({ ref: 'FareJourneyDeparture' })
)

export const RideLegSchema = v.pipe(
  v.object({
    type: v.literal('RIDE'),
    // Line key resolved against /operators; `operator` identifies who runs this leg.
    line: LineKeySchema,
    operator: OperatorCodeSchema,
    from: FareStationSchema,
    to: FareStationSchema,
    stationCount: v.pipe(v.number(), v.description('Jumlah stasiun yang dilewati, termasuk stasiun awal dan akhir.')),
    stops: v.pipe(v.array(FareStationSchema), v.description('Daftar stasiun lengkap dan urut, dari tempat naik sampai tempat turun.')),
    headsign: v.pipe(
      v.nullable(v.string()),
      v.description('Stasiun akhir yang dituju. Null kalau tidak bisa ditentukan.')
    ),
    distanceM: v.pipe(v.number(), v.description('Jarak tempuh tahap ini dalam meter.')),
    serviceLines: v.pipe(
      v.optional(v.array(LineRefSchema)),
      v.description('Cuma muncul di jalur yang dipakai bersama beberapa lin, jadi naik yang mana pun tetap sampai. Lin utamanya ditaruh paling depan.')
    ),
    /*
     * Published timetable times only; omitted when unknown (TransJakarta has no
     * timetable, and some rail trips lack intermediate stops). Observed bus
     * estimates go in `estimate` on FareJourneySchema instead.
     */
    departureAt: v.pipe(
      v.optional(v.string()),
      v.description('Jam berangkat dari stasiun naik, sesuai jadwal resmi. Cuma ada di tahap yang jadwalnya kami punya.'),
      v.metadata({ examples: ['2026-09-07T07:14:00+07:00'] })
    ),
    arrivalAt: v.pipe(
      v.optional(v.string()),
      v.description('Jam tiba di stasiun turun, sesuai jadwal resmi. Cuma ada di tahap yang jadwalnya kami punya.'),
      v.metadata({ examples: ['2026-09-07T07:31:00+07:00'] })
    ),
    lastService: v.pipe(
      v.optional(v.literal(true)),
      v.description('Ada dan bernilai `true` kalau ini kendaraan terakhir hari ini yang bisa dinaiki dari stasiun naik sampai stasiun turun tahap ini. Ketinggalan berarti tahap ini baru bisa dinaiki besok. Cuma ada di tahap yang jadwalnya kami punya.')
    ),
    /*
     * Scheduled time at each stop, index-aligned with `stops` (per-request,
     * uncached). Ends match `departureAt` and `arrivalAt`. Null means no
     * recorded time at that stop; consumers interpolate instead of guessing here.
     */
    stopTimes: v.pipe(
      v.optional(v.array(v.nullable(v.string()))),
      v.description('Jam kendaraan ada di tiap stasiun, urut sama dengan `stops`. Null kalau jamnya tidak tercatat. Cuma ada di tahap yang jadwalnya kami punya.'),
      v.metadata({ examples: [['2026-09-07T07:14:00+07:00', '2026-09-07T07:17:00+07:00', '2026-09-07T07:31:00+07:00']] })
    ),
    tripId: v.pipe(
      v.optional(v.string()),
      v.description('Penanda perjalanan kendaraan yang dinaiki. Jangan diurai, cuma buat membandingkan. Cuma ada di tahap yang jadwalnya kami punya.')
    ),
    /*
     * The engine's shortest change into this leg from the timed ride before it,
     * walks and in-station allowances included, at the rider's walking pace.
     * A client offering a later train on an earlier leg uses it to tell which
     * of `upcomingDepartures` that train still makes, instead of guessing.
     */
    minChangeS: v.pipe(
      v.optional(v.number()),
      v.description('Waktu pindah paling singkat dalam detik, dari turun di tahap naik sebelumnya sampai bisa naik di tahap ini, termasuk jalan kaki, sesuai kecepatan jalan penumpang. Tidak ada di tahap naik pertama atau tahap yang tidak punya jadwal.')
    ),
    /*
     * How the rider reaches this leg's platform when a level crossing stands
     * between (see tsundere's crossing.ts): over it, or round by the concourse
     * because it will be shut for a train.
     */
    crossingVia: v.pipe(
      v.optional(v.picklist(['CROSSING', 'CONCOURSE'])),
      v.description('Cara pindah ke peron tahap ini kalau harus menyeberang rel di dalam stasiun. `CROSSING` lewat perlintasan, `CONCOURSE` naik ke concourse lalu turun lagi karena perlintasannya bakal ditutup buat kereta yang lewat.')
    ),
    /*
     * Reachable departures for this leg, starting with the selected train
     * (per-request, uncached). Every entry is reachable from the previous leg.
     * Omitted for untimed legs.
     */
    upcomingDepartures: v.pipe(
      v.optional(v.array(LegDepartureSchema)),
      v.description('Kendaraan yang bisa dinaiki di tahap ini, urut dari yang paling cepat. Yang pertama selalu kendaraan yang dipakai di `departureAt`. Cuma ada di tahap yang jadwalnya kami punya.')
    ),
    /*
     * Trains due shortly BEFORE the caught one, which may still be at the
     * platform because trains run late. Kept out of `upcomingDepartures` so
     * its first entry stays the caught train for every client that reads it.
     * On a later leg some are only reachable from an earlier train on the leg
     * before; `minChangeS` tells which.
     */
    earlierDepartures: v.pipe(
      v.optional(v.array(LegDepartureSchema)),
      v.description('Kendaraan yang jadwalnya sudah lewat sedikit sebelum `departureAt` tapi mungkin masih di peron kalau telat, urut dari yang paling awal. Cuma ada kalau memang ada.')
    ),
    /*
     * Optional; PLATFORM_CODES contains only field-verified assignments since
     * platforms change with engineering work and operations. Omitted when
     * unknown. String to support island platform ranges such as "1/2".
     */
    platformCode: v.pipe(
      v.optional(v.string()),
      v.description('Peron tempat naik, kalau datanya sudah diverifikasi. Bisa berupa rentang kalau peronnya pulau.'),
      v.metadata({ examples: ['1/2'] })
    ),
    // The train changes number partway and runs on; riders stay on. Per request.
    continuesAs: v.pipe(
      v.optional(v.object({
        tripId: v.string(),
        station: FareStationSchema
      })),
      v.description('Ada kalau keretanya ganti nomor di tengah jalan dan jalan terus (misalnya Full Racket di Kampung Bandan). Penumpang tetap di kereta.')
    ),
    // Bitmask of thirds (1 front, 2 middle, 4 back). Field-checked entries only; see docs/best-car-position.md.
    carPosition: v.pipe(
      v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(6))),
      v.description('Posisi gerbong paling pas buat naik supaya turunnya dekat tujuan di stasiun turun. Bitmask: 1 depan, 2 tengah, 4 belakang, bisa digabung (3 = depan atau tengah). Depan = ujung yang jalan duluan. Cuma ada kalau datanya sudah dicek.'),
      v.metadata({ examples: [4] })
    ),
    carPositionFor: v.pipe(
      v.optional(v.string()),
      v.description('Tujuan yang dipakai buat `carPosition`: id pintu keluar (`LRTJBDB-SET:A`), `transfer:<kode lin>` buat ganti lin di stasiun yang sama, atau `transfer:<id stasiun>` buat jalan kaki ke stasiun lain. Tidak ada kalau sarannya berlaku ke mana pun tujuannya.'),
      v.metadata({ examples: ['LRTJBDB-SET:A'] })
    ),
    // Untimed answers only: the rider's arrival time picks the window, so the client renders them all.
    carPositionWindows: v.pipe(
      v.optional(v.array(v.object({
        from: v.pipe(v.string(), v.description('Jam mulai (HH:mm), inklusif.')),
        to: v.pipe(v.string(), v.description('Jam selesai (HH:mm), eksklusif. `03:00` artinya sampai akhir hari layanan.')),
        days: v.optional(v.array(v.picklist(['WD', 'SAT', 'SUN']))),
        mask: v.pipe(v.number(), v.description('Sama dengan `carPosition`. 0 artinya tidak ada saran di jam itu.'))
      }))),
      v.description('Posisi gerbong yang berubah tergantung jam tiba, misalnya karena arah eskalator diganti. Cuma ada kalau jawabannya tidak punya jam.')
    ),
    // Why a same-line change is at this stop. Second ride only, per request.
    changeHint: v.pipe(
      v.optional(v.picklist(['ORIGIN_SEAT', 'SAME_PLATFORM'])),
      v.description('Cuma ada di tahap kedua kalau ganti kereta di lin yang sama. `ORIGIN_SEAT` artinya kereta berikutnya berangkat dari stasiun ini, jadi lebih gampang dapat duduk. `SAME_PLATFORM` artinya keretanya datang di peron yang sama.')
    )
  }),
  v.title('FareRideLeg'),
  v.description('Tahap perjalanan naik kendaraan, dari stasiun naik sampai stasiun turun.'),
  v.metadata({ ref: 'FareRideLeg' })
)

export const TransferLegSchema = v.pipe(
  v.object({
    type: v.literal('TRANSFER'),
    from: FareStationSchema,
    to: FareStationSchema,
    distanceM: v.pipe(v.number(), v.description('Jarak jalan kaki dalam meter. Jalan kaki yang berurutan digabung jadi satu tahap, jaraknya dibulatkan ke atas: kelipatan 50 m kalau di bawah 500 m, selebihnya kelipatan 100 m.')),
    fare: v.pipe(
      v.optional(v.number()),
      v.description('Cuma ada di koridor berbayar. Transfer jalan kaki biasa gratis, jadi tidak punya ini.')
    ),
    corridorLabel: v.pipe(
      v.optional(v.string()),
      v.description('Nama koridor yang dilewati waktu pindah, kalau ada.')
    ),
    /*
     * Populated only by /_internal/trips (keeps /fares stable for OG cards and
     * embeds). OpenAPI emits a bare $ref for described objects, so the field
     * description is omitted from the spec.
     */
    fromExit: v.pipe(
      v.optional(ExitRefSchema),
      v.description('Pintu di stasiun asal tempat jalan kakinya mulai. Cuma diisi di /_internal/trips, dan cuma kalau sudah dicatat.')
    ),
    toExit: v.pipe(
      v.optional(ExitRefSchema),
      v.description('Pintu di stasiun tujuan tempat jalan kakinya masuk. Cuma diisi di /_internal/trips, dan cuma kalau sudah dicatat.')
    )
  }),
  v.title('FareTransferLeg'),
  v.description('Tahap pindah kendaraan, biasanya jalan kaki antar peron atau antar stasiun.'),
  v.metadata({ ref: 'FareTransferLeg' })
)

export const FareLegSchema = v.pipe(
  v.variant('type', [RideLegSchema, TransferLegSchema]),
  v.title('FareLeg'),
  v.description('Satu tahap perjalanan. Dibedakan lewat `type`.'),
  v.metadata({ ref: 'FareLeg' })
)

export const FareSegmentSchema = v.pipe(
  v.object({
    operator: OperatorCodeSchema,
    // Nested from/to to match other station references in the API.
    from: FareStationSchema,
    to: FareStationSchema,
    fare: v.pipe(
      v.nullable(v.number()),
      v.description('Tarif buat segmen ini dalam rupiah. Null kalau tidak bisa dihitung.')
    )
  }),
  v.title('FareSegment'),
  v.description('Satu bagian perjalanan yang ditagih. Tiap operator menagih per perjalanan menerus di jaringan mereka sendiri, makanya segment dan leg tidak selalu satu lawan satu.'),
  v.metadata({ ref: 'FareSegment' })
)

export const FareJourneyLabelSchema = v.pipe(
  v.picklist(['FEWEST_CHANGES', 'LEAST_WALKING', 'CHEAPEST', 'SHORTEST_WAIT']),
  v.title('FareJourneyLabel'),
  v.description('Kelebihan yang cuma dipunya satu pilihan rute: `FEWEST_CHANGES` paling jarang ganti kendaraan, `LEAST_WALKING` paling sedikit jalan kaki, `CHEAPEST` paling murah, `SHORTEST_WAIT` kendaraannya paling sering lewat. Kalau ada dua rute yang sama-sama unggul, dua-duanya tidak dapat label, biar labelnya benar-benar membedakan.'),
  v.metadata({ ref: 'FareJourneyLabel' })
)

/*
 * Intentionally omits `waitS` (used internally for SHORTEST_WAIT). It derives
 * from average headways instead of a timetable, so exposing seconds would imply
 * countdown precision the engine cannot guarantee. Per-leg `departureAt` values
 * come from published schedules and are omitted when no timetable exists.
 */
export const FareJourneySchema = v.pipe(
  v.object({
    legs: v.pipe(v.array(FareLegSchema), v.description('Perjalanan dari sisi penumpang: naik apa saja dan transfer di mana saja.')),
    segments: v.pipe(v.array(FareSegmentSchema), v.description('Perjalanan dari sisi penagihan tarif.')),
    totalFare: v.pipe(
      v.nullable(v.number()),
      v.description('Total dalam rupiah buat pilihan rute ini. Null kalau tarifnya tidak bisa dihitung.'),
      v.metadata({ examples: [14000] })
    ),
    totalDistanceM: v.pipe(v.number(), v.description('Total jarak pilihan rute ini dalam meter.')),
    transferCount: v.pipe(v.number(), v.description('Berapa kali harus pindah kendaraan, dihitung dari sisi penumpang.')),
    labels: v.pipe(
      v.array(FareJourneyLabelSchema),
      v.description('Boleh kosong, dan itu wajar: rute yang tidak menang sendirian di kriteria mana pun memang tidak punya kelebihan khusus buat disebut.')
    ),
    boardings: v.pipe(v.number(), v.description('Berapa kali naik kendaraan. Beda tipis dari `transferCount`: ganti kereta di peron yang sama tetap dihitung naik, tapi tidak dihitung transit.')),
    walkDistanceM: v.pipe(v.number(), v.description('Total jarak jalan kaki di pilihan rute ini dalam meter, apa adanya tanpa pembulatan, buat membandingkan rute. Buat ditampilkan, jumlahkan `distanceM` tahap jalan kakinya supaya sama dengan yang tertulis di tiap tahap.')),
    /*
     * Present only when every ride leg is timed, so the arrival time never
     * skips an untimed leg.
     */
    arrivalAt: v.pipe(
      v.optional(v.string()),
      v.description('Jam sampai tujuan. Cuma ada kalau semua tahap naik kendaraannya punya jadwal, jadi kalau ada tahap yang pakai TransJakarta memang tidak muncul.'),
      v.metadata({ examples: ['2026-09-07T08:02:00+07:00'] })
    ),
    /*
     * Distinguishes untimed routes (TransJakarta, incomplete rail stop lists)
     * from timed routes whose service has ended for the day. Set only in the
     * latter case so the UI can report when service resumes.
     */
    resumesAt: v.pipe(
      v.optional(v.string()),
      v.description('Jam berangkat pertama rute ini di hari layanan berikutnya. Cuma ada kalau rutenya punya jadwal tapi layanan hari ini sudah selesai.'),
      v.metadata({ examples: ['2026-09-08T04:05:00+07:00'] })
    ),
    /*
     * Later departures for the same route (dominated departures that leave
     * earlier without arriving sooner are excluded).
     */
    moreDepartures: v.pipe(
      v.optional(v.array(JourneyDepartureSchema)),
      v.description('Keberangkatan lain rute ini dalam satu jam ke depan, urut dari yang paling cepat, tidak termasuk yang ditampilkan di tahap-tahapnya. Cuma ada di rute yang jadwalnya kami punya.')
    ),
    /*
     * Estimate from observed TransJakarta run times and expected wait
     * (utils/observedRuntimes.ts). Set only when a journey includes TransJakarta,
     * has no `arrivalAt`, and every ride leg is timed or estimated. Kept off
     * individual legs so leg times remain timetable-only; never render as a clock time.
     */
    estimate: v.pipe(
      v.optional(v.object({
        durationS: v.pipe(
          v.number(),
          v.description('Perkiraan lama perjalanan dalam detik, dihitung dari jam yang diminta (`at`) sampai tiba, termasuk jalan kaki dan rata-rata waktu tunggu. Perkiraan dari pengamatan bus, bukan jadwal. Lama dari naik kendaraan pertama: `durationS - fromS`.'),
          v.metadata({ examples: [3420] })
        ),
        fromS: v.pipe(
          v.number(),
          v.description('Detik dari `at` sampai naik kendaraan pertama kalau tahap itu terjadwal (`departureAt` ada), selain itu 0. Biar lama perjalanannya bisa dihitung dari naik, sama seperti rute yang jadwalnya lengkap.'),
          v.metadata({ examples: [480] })
        ),
        rideS: v.pipe(
          v.array(v.nullable(v.number())),
          v.description('Sejajar dengan `legs`: perkiraan lama naik bus (detik) di tahap TransJakarta, null di tahap lain.')
        )
      })),
      v.description('Perkiraan waktu tempuh buat rute yang ada TransJakarta-nya, dari waktu tempuh bus yang teramati. Bukan jadwal: jangan ditampilkan sebagai jam berangkat atau jam tiba. Tidak ada kalau tidak bisa diperkirakan dengan jujur.')
    )
  }),
  v.title('FareJourney'),
  v.description('Satu pilihan rute lengkap dengan tarifnya. Rutenya dicari dengan membandingkan jumlah naik kendaraan, jarak jalan kaki, rata-rata lama nunggu, dan tarif. Lama nunggu TransJakarta ikut menghitung bus yang datang bergerombol, dan di ruas yang dilewati beberapa rute dihitung dari bus rute mana pun yang datang duluan. Jam berangkat dan tiba ikut ditampilkan di tahap yang jadwalnya kami punya.'),
  v.metadata({ ref: 'FareJourney' })
)

export const FareResultSchema = v.pipe(
  v.object({
    from: FareStationSchema,
    to: FareStationSchema,
    legs: v.pipe(v.array(FareLegSchema), v.description('Perjalanan dari sisi penumpang: naik apa saja dan transfer di mana saja.')),
    segments: v.pipe(v.array(FareSegmentSchema), v.description('Perjalanan dari sisi penagihan tarif.')),
    totalFare: v.pipe(
      v.nullable(v.number()),
      v.description('Total dalam rupiah, sudah termasuk batas tarif integrasi. Null kalau tarif buat pasangan stasiun ini tidak bisa dihitung.'),
      v.metadata({ examples: [14000] })
    ),
    totalDistanceM: v.pipe(v.number(), v.description('Total jarak seluruh perjalanan dalam meter.')),
    transferCount: v.pipe(v.number(), v.description('Berapa kali harus pindah kendaraan.'))
  }),
  v.title('FareResult'),
  v.description('Hasil pencarian rute: perjalanannya seperti apa (`legs`) dan tarifnya dihitung bagaimana (`segments`).'),
  v.metadata({ ref: 'FareResult' })
)

/*
 * Multi-journey response served by `/_internal/trips/:from/:to`.
 * Excluded from the public OpenAPI spec (`_internal` targets apps/web with no
 * compatibility guarantee); defined here so both apps share the schema.
 */
export const TripResultSchema = v.pipe(
  v.object({
    from: FareStationSchema,
    to: FareStationSchema,
    journeys: v.pipe(
      v.array(FareJourneySchema),
      v.description('Pilihan rute buat pasangan stasiun ini, diurutkan dari yang paling cepat sampai: jam tiba dari jadwal kalau ada, kalau tidak dari perkiraan TransJakarta (`estimate`). Kalau ada perkiraan yang ikut dibandingkan, rute baru dipindah ke depan kalau sampainya paling tidak 3 menit lebih cepat; selisih yang lebih kecil ikut urutan yang paling masuk akal. Rute yang tidak punya keduanya ada di belakang. Selalu ada isinya kalau rutenya ketemu.')
    )
  }),
  v.title('TripResult'),
  v.description('Beberapa pilihan rute sekaligus buat satu pasangan stasiun, masing-masing lengkap dengan tarifnya.'),
  v.metadata({ ref: 'TripResult' })
)

export type FareStation = v.InferOutput<typeof FareStationSchema>
export type FareLineRef = v.InferOutput<typeof LineRefSchema>
export type FareRideLeg = v.InferOutput<typeof RideLegSchema>
export type FareLegDeparture = v.InferOutput<typeof LegDepartureSchema>
export type FareJourneyDeparture = v.InferOutput<typeof JourneyDepartureSchema>
export type FareTransferLeg = v.InferOutput<typeof TransferLegSchema>
export type FareLeg = v.InferOutput<typeof FareLegSchema>
export type FareSegment = v.InferOutput<typeof FareSegmentSchema>
export type FareJourneyLabel = v.InferOutput<typeof FareJourneyLabelSchema>
export type FareJourney = v.InferOutput<typeof FareJourneySchema>
export type FareResult = v.InferOutput<typeof FareResultSchema>
export type TripResult = v.InferOutput<typeof TripResultSchema>

/* Aliases matching the web app's long-standing names for these shapes. */
export type FareResultStation = FareStation
export type FareResultLineRef = FareLineRef
export type FareResultRideLeg = FareRideLeg
export type FareResultTransferLeg = FareTransferLeg
export type FareResultLeg = FareLeg
export type FareResultSegment = FareSegment
