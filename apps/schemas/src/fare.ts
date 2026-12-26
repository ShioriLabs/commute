import * as v from 'valibot'
import { LineKeySchema, OperatorCodeSchema } from './common'
import { ExitRefSchema } from './station'

export const FareStationSchema = v.pipe(
  v.object({
    id: v.pipe(v.string(), v.metadata({ examples: ['KCI-SUD'] })),
    name: v.pipe(v.string(), v.metadata({ examples: ['Sudirman'] })),
    // Sent only by /_internal/trips. Omitted when the station has no coordinates.
    latitude: v.pipe(
      v.optional(v.number()),
      v.description('Lintang stasiun, kalau ada'),
      v.metadata({ examples: [-6.2026] })
    ),
    longitude: v.pipe(
      v.optional(v.number()),
      v.description('Bujur stasiun, kalau ada'),
      v.metadata({ examples: [106.8233] })
    )
  }),
  v.title('FareStation'),
  v.description('Stasiun di hasil pencarian tarif'),
  v.metadata({ ref: 'FareStation' })
)

export const LineRefSchema = v.pipe(
  v.object({
    line: LineKeySchema,
    headsign: v.pipe(
      v.nullable(v.string()),
      v.description('Stasiun tujuan akhir')
    )
  }),
  v.title('FareLineRef'),
  v.description('Lin di satu tahap perjalanan'),
  v.metadata({ ref: 'FareLineRef' })
)

export const LegDepartureSchema = v.pipe(
  v.object({
    departureAt: v.pipe(v.string(), v.description('Jam berangkat dari stasiun naik')),
    arrivalAt: v.pipe(v.string(), v.description('Jam tiba di stasiun turun')),
    tripId: v.pipe(v.string(), v.description('ID perjalanan. Cuma buat dibandingkan, jangan di-parse')),
    // May differ from the leg's own line on a trunk two lines share.
    line: LineKeySchema,
    headsign: v.pipe(
      v.optional(v.string()),
      v.description('Stasiun tujuan akhir, kalau ada di jadwal')
    ),
    // Latest arrival on the previous ride that still catches this one, given level crossing closures.
    connectBy: v.pipe(
      v.optional(v.string()),
      v.description('Batas jam tiba di tahap sebelumnya supaya masih kekejar. Cuma ada kalau pindahnya lewat perlintasan rel di stasiun, dan menggantikan `minChangeS`')
    )
  }),
  v.title('FareLegDeparture'),
  v.description('Satu kendaraan yang melayani tahap ini dari awal sampai akhir'),
  v.metadata({ ref: 'FareLegDeparture' })
)

export const JourneyDepartureSchema = v.pipe(
  v.object({
    departureAt: v.pipe(v.string(), v.description('Jam berangkat kendaraan pertama')),
    arrivalAt: v.pipe(
      v.optional(v.string()),
      v.description('Jam sampai tujuan, kalau semua tahapnya punya jadwal')
    )
  }),
  v.title('FareJourneyDeparture'),
  v.description('Keberangkatan lain di rute yang sama'),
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
    stationCount: v.pipe(v.number(), v.description('Jumlah stasiun, termasuk yang pertama dan terakhir')),
    stops: v.pipe(v.array(FareStationSchema), v.description('Semua stasiun, urut dari tempat naik sampai turun')),
    headsign: v.pipe(
      v.nullable(v.string()),
      v.description('Stasiun tujuan akhir. Null kalau tidak diketahui')
    ),
    distanceM: v.pipe(v.number(), v.description('Jarak tahap ini dalam meter')),
    serviceLines: v.pipe(
      v.optional(v.array(LineRefSchema)),
      v.description('Lin yang bisa dinaiki di jalur yang dipakai bersama, lin utama di depan')
    ),
    // Timetable times only; put observed bus estimates in `estimate`.
    departureAt: v.pipe(
      v.optional(v.string()),
      v.description('Jam berangkat, kalau tahap ini punya jadwal'),
      v.metadata({ examples: ['2026-09-07T07:14:00+07:00'] })
    ),
    arrivalAt: v.pipe(
      v.optional(v.string()),
      v.description('Jam tiba, kalau tahap ini punya jadwal'),
      v.metadata({ examples: ['2026-09-07T07:31:00+07:00'] })
    ),
    lastService: v.pipe(
      v.optional(v.literal(true)),
      v.description('Selalu `true` kalau ada: ini kendaraan terakhir hari ini')
    ),
    // Scheduled time per stop, aligned with `stops`. Null means no recorded time.
    stopTimes: v.pipe(
      v.optional(v.array(v.nullable(v.string()))),
      v.description('Jam di tiap stasiun, urut seperti `stops`. Null kalau tidak tercatat. Cuma ada kalau tahap ini punya jadwal'),
      v.metadata({ examples: [['2026-09-07T07:14:00+07:00', '2026-09-07T07:17:00+07:00', '2026-09-07T07:31:00+07:00']] })
    ),
    tripId: v.pipe(
      v.optional(v.string()),
      v.description('ID perjalanan, kalau tahap ini punya jadwal. Cuma buat dibandingkan, jangan di-parse')
    ),
    // Shortest change into this leg from the previous timed ride, at the rider's pace.
    minChangeS: v.pipe(
      v.optional(v.number()),
      v.description('Waktu pindah paling singkat dari tahap sebelumnya, dalam detik, termasuk jalan kaki. Tidak ada di tahap pertama atau tahap tanpa jadwal')
    ),
    // How the rider gets past a level crossing. See tsundere's crossing.ts.
    crossingVia: v.pipe(
      v.optional(v.picklist(['CROSSING', 'CONCOURSE'])),
      v.description('Cara menyeberang rel di dalam stasiun: `CROSSING` lewat perlintasan, `CONCOURSE` lewat concourse karena perlintasannya ditutup')
    ),
    // Reachable departures, starting with the selected train. Omitted for untimed legs.
    upcomingDepartures: v.pipe(
      v.optional(v.array(LegDepartureSchema)),
      v.description('Kendaraan yang bisa dinaiki, urut dari yang paling cepat. Yang pertama sama dengan `departureAt`. Cuma ada kalau tahap ini punya jadwal')
    ),
    // Trains due just before the caught one that may still be at the platform.
    earlierDepartures: v.pipe(
      v.optional(v.array(LegDepartureSchema)),
      v.description('Kendaraan yang jadwalnya baru lewat tapi mungkin masih di peron, urut dari yang paling awal')
    ),
    // Field-verified platforms only. String, to allow ranges such as "1/2".
    platformCode: v.pipe(
      v.optional(v.string()),
      v.description('Peron, kalau sudah diverifikasi. Bisa rentang kalau peronnya pulau'),
      v.metadata({ examples: ['1/2'] })
    ),
    // The train changes number partway and runs on; riders stay on. Per request.
    continuesAs: v.pipe(
      v.optional(v.object({
        tripId: v.string(),
        station: FareStationSchema
      })),
      v.description('Ada kalau keretanya ganti nomor di tengah jalan. Penumpang tetap di kereta')
    ),
    // Bitmask of thirds (1 front, 2 middle, 4 back). See docs/best-car-position.md.
    carPosition: v.pipe(
      v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(6))),
      v.description('Posisi gerbong paling pas buat turun, kalau sudah dicek. Bitmask: 1 depan, 2 tengah, 4 belakang, bisa digabung (3 = depan atau tengah)'),
      v.metadata({ examples: [4] })
    ),
    carPositionFor: v.pipe(
      v.optional(v.string()),
      v.description('Tujuan `carPosition`: id pintu keluar, `transfer:<kode lin>`, atau `transfer:<id stasiun>`. Tidak ada kalau berlaku ke mana pun'),
      v.metadata({ examples: ['LRTJBDB-SET:A'] })
    ),
    // Untimed answers only; the client renders every window.
    carPositionWindows: v.pipe(
      v.optional(v.array(v.object({
        from: v.pipe(v.string(), v.description('Jam mulai, `HH:mm`, inklusif')),
        to: v.pipe(v.string(), v.description('Jam selesai, `HH:mm`, eksklusif. `03:00` berarti sampai akhir hari layanan')),
        days: v.optional(v.array(v.picklist(['WD', 'SAT', 'SUN']))),
        mask: v.pipe(v.number(), v.description('Sama seperti `carPosition`, 0 berarti tidak ada saran'))
      }))),
      v.description('Posisi gerbong yang berubah tergantung jam. Cuma ada kalau jawabannya tidak punya jam')
    ),
    // Why a same-line change is at this stop. Second ride only, per request.
    changeHint: v.pipe(
      v.optional(v.picklist(['ORIGIN_SEAT', 'SAME_PLATFORM'])),
      v.description('Alasan ganti kereta di lin yang sama: `ORIGIN_SEAT` keretanya berangkat dari sini, jadi lebih gampang dapat duduk, `SAME_PLATFORM` peronnya sama')
    )
  }),
  v.title('FareRideLeg'),
  v.description('Tahap naik kendaraan'),
  v.metadata({ ref: 'FareRideLeg' })
)

export const TransferLegSchema = v.pipe(
  v.object({
    type: v.literal('TRANSFER'),
    from: FareStationSchema,
    to: FareStationSchema,
    distanceM: v.pipe(v.number(), v.description('Jarak jalan kaki dalam meter, dibulatkan ke atas per 50 m, atau per 100 m mulai dari 500 m')),
    fare: v.pipe(
      v.optional(v.number()),
      v.description('Biaya koridor berbayar. Tidak ada kalau transfernya gratis')
    ),
    corridorLabel: v.pipe(
      v.optional(v.string()),
      v.description('Nama koridor yang dilewati, kalau ada')
    ),
    // Sent only by /_internal/trips.
    fromExit: v.pipe(
      v.optional(ExitRefSchema),
      v.description('Pintu keluar di stasiun asal, kalau sudah dicatat. Cuma ada di `/_internal/trips`')
    ),
    toExit: v.pipe(
      v.optional(ExitRefSchema),
      v.description('Pintu masuk di stasiun tujuan, kalau sudah dicatat. Cuma ada di `/_internal/trips`')
    )
  }),
  v.title('FareTransferLeg'),
  v.description('Tahap pindah, biasanya jalan kaki'),
  v.metadata({ ref: 'FareTransferLeg' })
)

export const FareLegSchema = v.pipe(
  v.variant('type', [RideLegSchema, TransferLegSchema]),
  v.title('FareLeg'),
  v.description('Satu tahap perjalanan, dibedakan lewat `type`'),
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
      v.description('Tarif dalam rupiah. Null kalau tidak bisa dihitung')
    ),
    fareLabel: v.pipe(
      v.optional(v.string()),
      v.description('Nama tarifnya kalau bukan tarif normal, misalnya tarif integrasi atau Rp1 di hari libur')
    )
  }),
  v.title('FareSegment'),
  v.description('Satu bagian perjalanan yang ditagih operator. Jumlahnya bisa beda dari `legs`'),
  v.metadata({ ref: 'FareSegment' })
)

export const FareJourneyLabelSchema = v.pipe(
  v.picklist(['FEWEST_CHANGES', 'LEAST_WALKING', 'CHEAPEST', 'SHORTEST_WAIT']),
  v.title('FareJourneyLabel'),
  v.description('Kelebihan yang cuma dipunya rute ini: `FEWEST_CHANGES` paling jarang pindah, `LEAST_WALKING` paling sedikit jalan kaki, `CHEAPEST` paling murah, `SHORTEST_WAIT` paling sering lewat. Kalau seri, tidak ada yang dapat'),
  v.metadata({ ref: 'FareJourneyLabel' })
)

/** One journey. Omits `waitS`: it comes from average headways, not a timetable. */
export const FareJourneySchema = v.pipe(
  v.object({
    legs: v.pipe(v.array(FareLegSchema), v.description('Perjalanan dari sisi penumpang: naik apa dan pindah di mana')),
    segments: v.pipe(v.array(FareSegmentSchema), v.description('Perjalanan dari sisi tarif')),
    totalFare: v.pipe(
      v.nullable(v.number()),
      v.description('Total tarif dalam rupiah. Null kalau tidak bisa dihitung'),
      v.metadata({ examples: [14000] })
    ),
    totalDistanceM: v.pipe(v.number(), v.description('Total jarak dalam meter')),
    transferCount: v.pipe(v.number(), v.description('Berapa kali pindah kendaraan')),
    labels: v.pipe(
      v.array(FareJourneyLabelSchema),
      v.description('Boleh kosong kalau rutenya tidak unggul sendirian di kriteria mana pun')
    ),
    boardings: v.pipe(v.number(), v.description('Berapa kali naik kendaraan. Ganti kereta di peron yang sama ikut dihitung, beda dari `transferCount`')),
    walkDistanceM: v.pipe(v.number(), v.description('Total jalan kaki dalam meter tanpa pembulatan, buat membandingkan rute. Buat ditampilkan, jumlahkan `distanceM` tiap tahap')),
    // Set only when every ride leg is timed.
    arrivalAt: v.pipe(
      v.optional(v.string()),
      v.description('Jam sampai tujuan, kalau semua tahapnya punya jadwal'),
      v.metadata({ examples: ['2026-09-07T08:02:00+07:00'] })
    ),
    // Set only when a timed route has ended for the day, never for untimed routes.
    resumesAt: v.pipe(
      v.optional(v.string()),
      v.description('Jam berangkat pertama di hari layanan berikutnya, kalau layanan hari ini sudah selesai'),
      v.metadata({ examples: ['2026-09-08T04:05:00+07:00'] })
    ),
    // Later departures on the same route, without dominated ones. Earlier ones with `arriveBy`.
    moreDepartures: v.pipe(
      v.optional(v.array(JourneyDepartureSchema)),
      v.description('Keberangkatan lain di rute ini dalam satu jam ke depan, urut dari yang paling cepat. Dengan `arriveBy`, isinya keberangkatan yang lebih awal, urut dari yang paling dekat')
    ),
    // Only with `arriveBy`, on a timed route no train of which makes it.
    late: v.pipe(
      v.optional(v.literal(true)),
      v.description('Tidak ada kereta di rute ini yang sampai sebelum `arriveBy`. Jamnya dari kereta pertama hari itu')
    ),
    // Only with `arriveBy`, on a route that starts with TransJakarta. The rider's time, never a bus's.
    leaveBy: v.pipe(
      v.optional(v.string()),
      v.description('Perkiraan paling lambat mulai jalan biar sampai sebelum `arriveBy`, dengan jeda buat bus yang telat. Bukan jam bus, tulis "sekitar"'),
      v.metadata({ examples: ['2026-12-28T07:15:00+07:00'] })
    ),
    // Estimate from observed TransJakarta run times. Never render as a clock time.
    estimate: v.pipe(
      v.optional(v.object({
        durationS: v.pipe(
          v.number(),
          v.description('Perkiraan lama perjalanan dalam detik, dari `at` sampai tiba, termasuk jalan kaki dan menunggu. Dengan `arriveBy`, dari `leaveBy` atau kereta pertama'),
          v.metadata({ examples: [3420] })
        ),
        fromS: v.pipe(
          v.number(),
          v.description('Detik dari `at` sampai naik kendaraan pertama kalau ada jadwalnya, selain itu 0. Lama sejak naik: `durationS - fromS`'),
          v.metadata({ examples: [480] })
        ),
        rideS: v.pipe(
          v.array(v.nullable(v.number())),
          v.description('Perkiraan lama naik TransJakarta dalam detik, urut seperti `legs`. Null di tahap lain')
        )
      })),
      v.description('Perkiraan waktu tempuh buat rute dengan TransJakarta. Bukan jadwal, jangan ditampilkan sebagai jam')
    )
  }),
  v.title('FareJourney'),
  v.description('Satu pilihan rute dengan tarifnya'),
  v.metadata({ ref: 'FareJourney' })
)

export const FareResultSchema = v.pipe(
  v.object({
    from: FareStationSchema,
    to: FareStationSchema,
    legs: v.pipe(v.array(FareLegSchema), v.description('Perjalanan dari sisi penumpang: naik apa dan pindah di mana')),
    segments: v.pipe(v.array(FareSegmentSchema), v.description('Perjalanan dari sisi tarif')),
    totalFare: v.pipe(
      v.nullable(v.number()),
      v.description('Total tarif dalam rupiah, sudah termasuk tarif integrasi. Null kalau tidak bisa dihitung'),
      v.metadata({ examples: [14000] })
    ),
    totalDistanceM: v.pipe(v.number(), v.description('Total jarak dalam meter')),
    transferCount: v.pipe(v.number(), v.description('Berapa kali pindah kendaraan'))
  }),
  v.title('FareResult'),
  v.description('Rute (`legs`) dan perhitungan tarifnya (`segments`)'),
  v.metadata({ ref: 'FareResult' })
)

/** The deadline asked for. Present only on an arrive-by answer. */
export const ArriveBySchema = v.pipe(
  v.optional(v.string()),
  v.description('Batas jam sampai yang diminta. Cuma ada kalau `arriveBy` dikirim'),
  v.metadata({ examples: ['2026-12-28T08:30:00+07:00'] })
)

/** Response of `/_internal/trips/:from/:to`. Not in the public OpenAPI spec. */
export const TripResultSchema = v.pipe(
  v.object({
    from: FareStationSchema,
    to: FareStationSchema,
    journeys: v.pipe(
      v.array(FareJourneySchema),
      v.description('Pilihan rute, urut dari yang paling cepat sampai. Perkiraan TransJakarta baru naik ke depan kalau lebih cepat minimal 3 menit. Rute tanpa jadwal atau perkiraan ada di belakang. Dengan `arriveBy`, urut dari yang paling akhir berangkat, dan rute dengan TransJakarta ada di belakang')
    ),
    arriveBy: ArriveBySchema
  }),
  v.title('TripResult'),
  v.description('Beberapa pilihan rute antara dua stasiun'),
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

/** Aliases for the web app's names. */
export type FareResultStation = FareStation
export type FareResultLineRef = FareLineRef
export type FareResultRideLeg = FareRideLeg
export type FareResultTransferLeg = FareTransferLeg
export type FareResultLeg = FareLeg
export type FareResultSegment = FareSegment
