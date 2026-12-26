import * as v from 'valibot'
import { LineKeySchema, OperatorCodeSchema } from './common'
import { ArriveBySchema, FareJourneySchema, FareStationSchema, LegDepartureSchema, LineRefSchema, RideLegSchema } from './fare'
import { ExitRefSchema } from './station'

// Response of `/_internal/otw/:from/:to`. See docs/trip-events.md.

const ride = RideLegSchema.entries
const journey = FareJourneySchema.entries

const stepId = v.pipe(
  v.string(),
  v.description('ID langkah, tetap sama selama rutenya sama. Pakai ini, bukan urutannya'),
  v.metadata({ examples: ['l0.board'] })
)

export const OtwTapSchema = v.pipe(
  v.object({
    direction: v.pipe(v.picklist(['IN', 'OUT']), v.description('`IN` tap masuk, `OUT` tap keluar')),
    operator: OperatorCodeSchema,
    segment: v.pipe(
      v.optional(v.number()),
      v.description('Urutan di `segments` yang dibayar tap ini. Tidak ada kalau cuma numpang lewat koridor berbayar')
    ),
    surcharge: v.pipe(
      v.optional(v.object({
        fare: v.pipe(v.number(), v.description('Biaya dalam rupiah')),
        label: v.pipe(v.string(), v.description('Nama koridor'))
      })),
      v.description('Biaya lewat koridor berbayar, di luar `segments`')
    )
  }),
  v.title('OtwTap'),
  v.description('Tap di gerbang tiket. Tidak ada kalau tidak perlu tap'),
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
      v.description('Posisi gerbong yang berubah tergantung jam. Kalau ada, `carPosition` cuma berlaku buat kereta di langkah ini, bukan yang di `departures`')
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
      v.description('Lama naik dalam detik, dari jadwal atau perkiraan TransJakarta. Tidak ada kalau dua-duanya tidak ada')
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
      tripId: v.pipe(v.string(), v.description('ID perjalanan setelah ganti nomor')),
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
      v.description('Jarak jalan kaki dalam meter. 0 berarti belum diukur, pakai `durationS`')
    ),
    durationS: v.pipe(
      v.number(),
      v.description('Lama jalan kaki dalam detik, dari peron ke peron. Sudah termasuk di `minChangeS`, kecuali perlintasan rel tepat setelah `ENTER`, yang sudah dihitung di `connectBy`')
    ),
    via: v.pipe(
      v.optional(v.picklist(['CROSSING', 'CONCOURSE'])),
      v.description('Cara pindah peron di dalam stasiun: `CROSSING` lewat perlintasan rel, `CONCOURSE` lewat concourse')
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
  v.description('Satu langkah penumpang. Cuma `RIDE` dan `WALK` yang punya durasi'),
  v.metadata({ ref: 'OtwStep' })
)

export const OtwDeparturesSchema = v.pipe(
  v.object({
    byBoard: v.pipe(
      v.array(v.object({
        step: v.pipe(v.string(), v.description('`id` langkah `BOARD`-nya')),
        minChangeS: ride.minChangeS,
        upcoming: v.pipe(v.array(LegDepartureSchema), v.description('Kendaraan yang bisa dinaiki, urut dari yang paling cepat. Yang pertama dipakai di langkah `BOARD`')),
        earlier: ride.earlierDepartures
      })),
      v.description('Pilihan kendaraan per langkah naik, cuma buat yang punya jadwal')
    ),
    more: journey.moreDepartures,
    resumesAt: journey.resumesAt
  }),
  v.title('OtwDepartures'),
  v.description('Keberangkatan lain di rute yang sama'),
  v.metadata({ ref: 'OtwDepartures' })
)

export const OtwJourneySchema = v.pipe(
  v.object({
    key: v.pipe(v.string(), v.description('Kode rute buat dibagikan, sama dengan `?j=` di web')),
    steps: v.pipe(v.array(OtwStepSchema), v.description('Langkah penumpang, urut dari awal sampai tujuan')),
    segments: journey.segments,
    totalFare: journey.totalFare,
    totalDistanceM: journey.totalDistanceM,
    transferCount: journey.transferCount,
    boardings: journey.boardings,
    walkDistanceM: journey.walkDistanceM,
    labels: journey.labels,
    arrivalAt: journey.arrivalAt,
    late: journey.late,
    leaveBy: journey.leaveBy,
    estimate: v.pipe(
      v.optional(v.object({
        durationS: v.pipe(v.number(), v.description('Perkiraan lama perjalanan dalam detik, dari `at` sampai tiba')),
        fromS: v.pipe(v.number(), v.description('Detik dari `at` sampai naik kendaraan pertama kalau ada jadwalnya, selain itu 0'))
      })),
      v.description('Perkiraan waktu tempuh buat rute dengan TransJakarta. Bukan jadwal, jangan ditampilkan sebagai jam')
    ),
    departures: v.optional(OtwDeparturesSchema)
  }),
  v.title('OtwJourney'),
  v.description('Satu pilihan rute dalam urutan langkah'),
  v.metadata({ ref: 'OtwJourney' })
)

export const OtwResultSchema = v.pipe(
  v.object({
    from: FareStationSchema,
    to: FareStationSchema,
    journeys: v.pipe(v.array(OtwJourneySchema), v.description('Pilihan rute, urutannya sama dengan `/_internal/trips`')),
    arriveBy: ArriveBySchema
  }),
  v.title('OtwResult'),
  v.description('Beberapa pilihan rute dalam urutan langkah'),
  v.metadata({ ref: 'OtwResult' })
)

export type OtwTap = v.InferOutput<typeof OtwTapSchema>
export type OtwStep = v.InferOutput<typeof OtwStepSchema>
export type OtwStepType = OtwStep['type']
export type OtwDepartures = v.InferOutput<typeof OtwDeparturesSchema>
export type OtwJourney = v.InferOutput<typeof OtwJourneySchema>
export type OtwResult = v.InferOutput<typeof OtwResultSchema>
