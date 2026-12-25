import * as v from 'valibot'
import { LineKeySchema, OperatorCodeSchema } from './common'
import { FareJourneySchema, FareStationSchema, LegDepartureSchema, LineRefSchema, RideLegSchema } from './fare'
import { ExitRefSchema } from './station'

/*
 * Response of `/_internal/otw/:from/:to`: what the rider does, in order.
 * See docs/trip-events.md. Not in the public OpenAPI spec, like TripResult.
 */

const ride = RideLegSchema.entries
const journey = FareJourneySchema.entries

const stepId = v.pipe(
  v.string(),
  v.description('Penanda langkah, tetap sama selama rutenya sama. Pakai ini buat menunjuk langkah, bukan urutannya.'),
  v.metadata({ examples: ['l0.board'] })
)

export const OtwTapSchema = v.pipe(
  v.object({
    direction: v.pipe(v.picklist(['IN', 'OUT']), v.description('`IN` tap masuk, `OUT` tap keluar.')),
    operator: OperatorCodeSchema,
    segment: v.pipe(
      v.optional(v.number()),
      v.description('Urutan di `segments` yang dibayar lewat tap ini. Tidak ada kalau tap-nya bukan bagian dari segmen mana pun, misalnya cuma numpang lewat koridor berbayar.')
    ),
    surcharge: v.pipe(
      v.optional(v.object({
        fare: v.pipe(v.number(), v.description('Biaya dalam rupiah.')),
        label: v.pipe(v.string(), v.description('Nama koridornya.'))
      })),
      v.description('Biaya numpang lewat koridor berbayar, di luar tarif segmen. Tarif segmen biasa dilihat di `segments`.')
    )
  }),
  v.title('OtwTap'),
  v.description('Tap di gerbang tiket. Langkah yang tidak punya ini berarti tidak perlu tap.'),
  v.metadata({ ref: 'OtwTap' })
)

const door = v.optional(ExitRefSchema)

export const OtwEnterStepSchema = v.pipe(
  v.object({
    id: stepId,
    type: v.literal('ENTER'),
    station: FareStationSchema,
    exit: door,
    tap: v.optional(OtwTapSchema)
  }),
  v.title('OtwEnterStep'),
  v.metadata({ ref: 'OtwEnterStep' })
)

export const OtwExitStepSchema = v.pipe(
  v.object({
    id: stepId,
    type: v.literal('EXIT'),
    station: FareStationSchema,
    exit: door,
    tap: v.optional(OtwTapSchema)
  }),
  v.title('OtwExitStep'),
  v.metadata({ ref: 'OtwExitStep' })
)

/** A gate crossed without leaving the building (KRL to KA Bandara at Manggarai). */
export const OtwTapStepSchema = v.pipe(
  v.object({
    id: stepId,
    type: v.literal('TAP'),
    station: FareStationSchema,
    tap: OtwTapSchema
  }),
  v.title('OtwTapStep'),
  v.metadata({ ref: 'OtwTapStep' })
)

export const OtwBoardStepSchema = v.pipe(
  v.object({
    id: stepId,
    type: v.literal('BOARD'),
    station: FareStationSchema,
    line: LineKeySchema,
    headsign: ride.headsign,
    at: ride.departureAt,
    tripId: ride.tripId,
    platform: ride.platformCode,
    hint: ride.changeHint,
    lastService: ride.lastService,
    carPosition: ride.carPosition,
    carPositionFor: ride.carPositionFor,
    carPositionWindows: v.pipe(
      ride.carPositionWindows,
      v.description('Posisi gerbong yang berubah tergantung jam tiba, misalnya karena arah eskalator diganti. Kalau ada, `carPosition` cuma berlaku buat kereta di langkah ini, bukan buat pilihan lain di `departures`.')
    )
  }),
  v.title('OtwBoardStep'),
  v.metadata({ ref: 'OtwBoardStep' })
)

export const OtwRideStepSchema = v.pipe(
  v.object({
    id: stepId,
    type: v.literal('RIDE'),
    line: LineKeySchema,
    operator: OperatorCodeSchema,
    serviceLines: v.optional(v.array(LineRefSchema)),
    headsign: ride.headsign,
    stops: ride.stops,
    stopTimes: ride.stopTimes,
    distanceM: ride.distanceM,
    durationS: v.pipe(
      v.optional(v.number()),
      v.description('Lama naik dalam detik: dari jadwal kalau `stopTimes` ada, kalau tidak dari perkiraan TransJakarta. Tidak ada kalau dua-duanya tidak ada.')
    )
  }),
  v.title('OtwRideStep'),
  v.metadata({ ref: 'OtwRideStep' })
)

/** The train renumbers and runs on; the rider stays in their seat. */
export const OtwStayStepSchema = v.pipe(
  v.object({
    id: stepId,
    type: v.literal('STAY'),
    station: FareStationSchema,
    continuesAs: v.object({
      tripId: v.pipe(v.string(), v.description('Penanda perjalanan setelah ganti nomor.')),
      headsign: ride.headsign
    })
  }),
  v.title('OtwStayStep'),
  v.metadata({ ref: 'OtwStayStep' })
)

export const OtwAlightStepSchema = v.pipe(
  v.object({
    id: stepId,
    type: v.literal('ALIGHT'),
    station: FareStationSchema,
    at: ride.arrivalAt
  }),
  v.title('OtwAlightStep'),
  v.metadata({ ref: 'OtwAlightStep' })
)

export const OtwWalkStepSchema = v.pipe(
  v.object({
    id: stepId,
    type: v.literal('WALK'),
    from: FareStationSchema,
    to: FareStationSchema,
    distanceM: v.pipe(
      v.optional(v.number()),
      v.description('Jarak jalan kaki dalam meter. 0 artinya belum diukur, jadi pakai `durationS`. Tidak ada kalau jaraknya memang tidak kami punya.')
    ),
    durationS: v.pipe(
      v.number(),
      v.description('Lama jalan kaki dalam detik, dari peron ke peron, sesuai kecepatan jalan penumpang. Selalu ada. Sudah termasuk di `minChangeS`, kecuali jalan di dalam stasiun yang langsung setelah `ENTER` (perlintasan rel di Sudirman): itu ditambahkan di luarnya, dan sudah dihitung di `connectBy`.')
    ),
    via: v.pipe(
      v.optional(v.picklist(['CROSSING', 'CONCOURSE'])),
      v.description('Cara pindah peron di dalam satu stasiun: `CROSSING` lewat perlintasan rel, `CONCOURSE` naik ke concourse lalu turun lagi.')
    )
  }),
  v.title('OtwWalkStep'),
  v.metadata({ ref: 'OtwWalkStep' })
)

export const OtwStepSchema = v.pipe(
  v.variant('type', [
    OtwEnterStepSchema,
    OtwExitStepSchema,
    OtwTapStepSchema,
    OtwBoardStepSchema,
    OtwRideStepSchema,
    OtwStayStepSchema,
    OtwAlightStepSchema,
    OtwWalkStepSchema
  ]),
  v.title('OtwStep'),
  v.description('Satu hal yang dilakukan penumpang. Cuma `RIDE` dan `WALK` yang punya durasi, sisanya kejadian sesaat.'),
  v.metadata({ ref: 'OtwStep' })
)

export const OtwDeparturesSchema = v.pipe(
  v.object({
    byBoard: v.pipe(
      v.array(v.object({
        step: v.pipe(v.string(), v.description('`id` langkah `BOARD` yang punya pilihan ini.')),
        minChangeS: ride.minChangeS,
        upcoming: v.pipe(v.array(LegDepartureSchema), v.description('Kendaraan yang bisa dinaiki, urut dari yang paling cepat. Yang pertama selalu yang dipakai di langkah `BOARD`-nya.')),
        earlier: ride.earlierDepartures
      })),
      v.description('Pilihan kendaraan lain per langkah naik. Cuma langkah yang jadwalnya kami punya.')
    ),
    more: journey.moreDepartures,
    resumesAt: journey.resumesAt
  }),
  v.title('OtwDepartures'),
  v.description('Pilihan keberangkatan lain di rute yang sama.'),
  v.metadata({ ref: 'OtwDepartures' })
)

export const OtwJourneySchema = v.pipe(
  v.object({
    key: v.pipe(v.string(), v.description('Nama rute ini buat dibagikan, sama dengan `?j=` di web.')),
    steps: v.pipe(v.array(OtwStepSchema), v.description('Yang dilakukan penumpang, urut dari awal sampai tujuan.')),
    segments: journey.segments,
    totalFare: journey.totalFare,
    totalDistanceM: journey.totalDistanceM,
    transferCount: journey.transferCount,
    boardings: journey.boardings,
    walkDistanceM: journey.walkDistanceM,
    labels: journey.labels,
    arrivalAt: journey.arrivalAt,
    estimate: v.pipe(
      v.optional(v.object({
        durationS: v.pipe(v.number(), v.description('Perkiraan lama perjalanan dalam detik, dihitung dari jam yang diminta (`at`) sampai tiba.')),
        fromS: v.pipe(v.number(), v.description('Detik dari `at` sampai naik kendaraan pertama kalau itu terjadwal, selain itu 0.'))
      })),
      v.description('Perkiraan waktu tempuh buat rute yang ada TransJakarta-nya. Bukan jadwal: jangan ditampilkan sebagai jam.')
    ),
    departures: v.optional(OtwDeparturesSchema)
  }),
  v.title('OtwJourney'),
  v.description('Satu pilihan rute sebagai urutan langkah.'),
  v.metadata({ ref: 'OtwJourney' })
)

export const OtwResultSchema = v.pipe(
  v.object({
    from: FareStationSchema,
    to: FareStationSchema,
    journeys: v.pipe(v.array(OtwJourneySchema), v.description('Pilihan rute, urutannya sama dengan `/_internal/trips`.'))
  }),
  v.title('OtwResult'),
  v.description('Beberapa pilihan rute buat satu pasangan stasiun, masing-masing sebagai urutan langkah.'),
  v.metadata({ ref: 'OtwResult' })
)

export type OtwTap = v.InferOutput<typeof OtwTapSchema>
export type OtwStep = v.InferOutput<typeof OtwStepSchema>
export type OtwStepType = OtwStep['type']
export type OtwDepartures = v.InferOutput<typeof OtwDeparturesSchema>
export type OtwJourney = v.InferOutput<typeof OtwJourneySchema>
export type OtwResult = v.InferOutput<typeof OtwResultSchema>
