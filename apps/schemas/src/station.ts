import * as v from 'valibot'
import type { HexColored } from './common'
import { AmenitySchema, LineKeySchema, OperatorCodeSchema, RegionCodeSchema } from './common'

const stationIdentity = {
  id: v.pipe(
    v.string(),
    v.description('ID yang stabil, formatnya `{operatorCode}-{stationCode}`. Dipakai buat cek tarif'),
    v.metadata({ examples: ['KCI-SUDB'] })
  ),
  name: v.pipe(
    v.string(),
    v.description('Nama yang ditampilkan ke penumpang'),
    v.metadata({ examples: ['BNI City'] })
  ),
  officialName: v.pipe(
    v.string(),
    v.description('Nama versi operator, bisa beda dari nama tampilannya. BNI City, misalnya, masih "SUDIRMAN BARU" di KCI'),
    v.metadata({ examples: ['SUDIRMAN BARU'] })
  ),
  code: v.pipe(
    v.string(),
    v.description('Kode stasiun versi operator, cuma unik di dalam satu operator'),
    v.metadata({ examples: ['SUDB'] })
  ),
  operator: OperatorCodeSchema,
  lines: v.pipe(
    v.array(LineKeySchema),
    v.description('Lin yang berhenti di sini. Kosong kalau stasiunnya cuma buat routing')
  )
}

export const StationSchema = v.pipe(
  v.object({
    ...stationIdentity,
    regionCode: RegionCodeSchema,
    amenities: v.array(AmenitySchema),
    latitude: v.pipe(
      v.nullable(v.number()),
      v.description('Lintang WGS84. Null kalau belum disurvei'),
      v.metadata({ examples: [-6.2015] })
    ),
    longitude: v.pipe(
      v.nullable(v.number()),
      v.metadata({ examples: [106.8196] })
    ),
    score: v.pipe(
      v.number(),
      v.description('Seberapa ramai stasiunnya, 0 sampai 100. Dari jumlah penumpang kalau operatornya merilis, sisanya perkiraan. TransJakarta masih 0')
    ),
    searchable: v.pipe(
      v.boolean(),
      v.description('False kalau stasiunnya cuma buat routing. Selalu true di endpoint daftar')
    )
  }),
  v.title('Station'),
  v.description('Stasiun dengan fasilitas, koordinat, dan linnya'),
  v.metadata({ ref: 'Station' })
)

/** Compact station reference used in hub members and transfer destinations. */
export const StationRefSchema = v.pipe(
  v.object(stationIdentity),
  v.title('StationRef'),
  v.description('Stasiun versi ringkas, tanpa fasilitas dan koordinat'),
  v.metadata({ ref: 'StationRef' })
)

export const ExitSignSchema = v.pipe(
  v.object({
    text: v.pipe(v.string(), v.description('Tulisan persis seperti di papan'), v.metadata({ examples: ['Jl. Kendal'] })),
    kind: v.pipe(
      v.optional(v.picklist(['RAIL', 'BUS'])),
      v.description('Ikon di papan, kalau ada: `RAIL` stasiun kereta, `BUS` halte bus')
    ),
    stationId: v.pipe(
      v.optional(v.string()),
      v.description('Station ID yang dimaksud, kalau ada. Tidak diisi buat jalan atau gedung'),
      v.metadata({ examples: ['MRTJ-DKA'] })
    )
  }),
  v.title('ExitSign'),
  v.description('Satu baris di papan petunjuk pintu keluar'),
  v.metadata({ ref: 'ExitSign' })
)

/** A station's exits, referenced from transfers and listed by the exits endpoint. */
export const ExitRefSchema = v.pipe(
  v.object({
    id: v.pipe(v.string(), v.metadata({ examples: ['MRTJ-IST:B'] })),
    ref: v.pipe(
      v.string(),
      v.description('Nama pintu persis seperti di papan'),
      v.metadata({ examples: ['B'] })
    ),
    name: v.pipe(
      v.nullable(v.string()),
      v.description('Jalan atau penanda di depan pintu. Null kalau belum dicatat')
    ),
    signs: v.pipe(
      v.nullable(v.array(ExitSignSchema)),
      v.description('Isi papan petunjuk, urut seperti aslinya. Null kalau belum dicatat')
    )
  }),
  v.title('ExitRef'),
  v.description('Pintu keluar versi ringkas, tanpa koordinat'),
  v.metadata({ ref: 'ExitRef' })
)

export const StationExitSchema = v.pipe(
  v.object({
    ...ExitRefSchema.entries,
    latitude: v.pipe(v.nullable(v.number()), v.description('Koordinat pintunya, bukan stasiunnya. Null kalau belum diukur')),
    longitude: v.nullable(v.number()),
    source: v.pipe(
      v.picklist(['FIELD', 'OPERATOR', 'OSM']),
      v.description('Sumber data: `FIELD` dicek di lokasi, `OPERATOR` peta resmi operator, `OSM` OpenStreetMap (ODbL, wajib atribusi)')
    )
  }),
  v.title('StationExit'),
  v.description('Satu pintu keluar stasiun'),
  v.metadata({ ref: 'StationExit' })
)

/** INTERNAL transfers carry a station reference; EXTERNAL ones only a name and operator. */
const TransferBaseEntries = {
  id: v.string(),
  // Matches FareLeg.distanceM and FareResult.totalDistanceM.
  distanceM: v.pipe(
    v.number(),
    v.description('Jarak jalan kaki dalam meter'),
    v.metadata({ examples: [90] })
  ),
  // Usually null in production.
  notes: v.pipe(
    v.nullable(v.string()),
    v.description('Petunjuk jalan kaki. Null kalau tidak ada')
  ),
  fromExit: v.pipe(
    v.optional(ExitRefSchema),
    v.description('Pintu keluar di stasiun asal, kalau sudah dicatat')
  )
}

export const InternalTransferSchema = v.pipe(
  v.object({
    ...TransferBaseEntries,
    dataType: v.literal('INTERNAL'),
    toStation: StationRefSchema,
    toExit: v.pipe(
      v.optional(ExitRefSchema),
      v.description('Pintu masuk di stasiun tujuan, kalau sudah dicatat')
    )
  }),
  v.title('InternalTransfer'),
  v.description('Transfer ke stasiun yang ada di API ini'),
  v.metadata({ ref: 'InternalTransfer' })
)

export const ExternalTransferSchema = v.pipe(
  v.object({
    ...TransferBaseEntries,
    dataType: v.literal('EXTERNAL'),
    toStation: v.object({
      name: v.string(),
      operatorName: v.pipe(
        v.string(),
        v.description('Nama operator, karena layanannya tidak punya kode di API ini')
      )
    })
  }),
  v.title('ExternalTransfer'),
  v.description('Transfer ke layanan di luar API ini, cuma ada namanya'),
  v.metadata({ ref: 'ExternalTransfer' })
)

export const TransferSchema = v.pipe(
  v.variant('dataType', [InternalTransferSchema, ExternalTransferSchema]),
  v.title('Transfer'),
  v.description('Satu transfer, dibedakan lewat `dataType`'),
  v.metadata({ ref: 'Transfer' })
)

export const HeadwayRowSchema = v.pipe(
  v.object({
    line: v.pipe(
      v.string(),
      v.description('Line key, formatnya `OPERATOR:CODE`')
    ),
    headwayS: v.pipe(
      v.nullable(v.number()),
      v.description('Rata-rata jarak antar kendaraan dalam detik. Null kalau lin tidak jalan di hari yang diminta')
    ),
    source: v.pipe(
      v.picklist(['STOP', 'LINE']),
      v.description('`STOP` angka di stasiun ini, `LINE` rata-rata satu lin')
    ),
    weekendOnly: v.pipe(
      v.optional(v.literal(true)),
      v.description('DEPRECATED, pakai `days`. Selalu `true` kalau ada: lin tidak jalan di hari kerja')
    ),
    days: v.pipe(
      v.optional(v.array(v.picklist(['WD', 'SAT', 'SUN']))),
      v.description('Hari lin ini jalan: `WD` Senin-Jumat, `SAT` Sabtu, `SUN` Minggu. Tidak ada kalau jalan tiap hari')
    ),
    boundFor: v.pipe(
      v.optional(v.string()),
      v.description('Tujuan akhir arah ini. Cuma ada kalau frekuensi dua arahnya beda')
    ),
    scheduledS: v.pipe(
      v.optional(v.nullable(v.number())),
      v.description('`headwayS` menurut jadwal GTFS, sebelum disesuaikan per jam. Cuma ada bersama `basis`')
    ),
    basis: v.pipe(
      v.optional(v.picklist(['OBSERVED', 'INTERPOLATED', 'SCALED'])),
      v.description('Asal `headwayS`, cuma buat TransJakarta: `OBSERVED` diukur dari posisi bus di jam itu, `INTERPOLATED` diperkirakan dari jam terdekat, `SCALED` angka jadwal yang disesuaikan per jam. Tidak ada kalau angkanya langsung dari jadwal')
    ),
    serviceHours: v.pipe(
      v.optional(v.union([
        v.object({
          start: v.pipe(v.string(), v.description('Jam mulai, `HH:MM` waktu Jakarta'), v.metadata({ examples: ['05:00'] })),
          end: v.pipe(v.string(), v.description('Jam selesai, `HH:MM` waktu Jakarta. Bisa lebih kecil dari `start` kalau lewat tengah malam'), v.metadata({ examples: ['22:00'] }))
        }),
        v.object({
          allDay: v.pipe(v.literal(true), v.description('Lin jalan 24 jam'))
        })
      ])),
      v.description('Jam operasional lin di hari yang diminta, cuma buat TransJakarta. Kalau tidak ada berarti tidak diketahui, bukan 24 jam')
    )
  }),
  v.title('HeadwayRow'),
  v.description('Seberapa sering kendaraan lewat. Bukan jadwal, jadi tidak bisa dipakai buat tahu keberangkatan berikutnya'),
  v.metadata({ ref: 'HeadwayRow' })
)

export type HeadwayRow = v.InferOutput<typeof HeadwayRowSchema>

/** Keep levels as integers so generated Kotlin supports < and >. */
const densityLevel = (description: string) => v.pipe(
  v.number(),
  v.integer(),
  v.minValue(0),
  v.maxValue(3),
  v.description(description)
)

export const DensityRangeSchema = v.pipe(
  v.object({
    min: densityLevel('Batas bawah: 0 lengang, 1 ramai, 2 padat, 3 sangat padat'),
    max: densityLevel('Batas atas, skalanya sama')
  }),
  v.title('DensityRange'),
  v.description('Rentang perkiraan kepadatan. Makin sempit, makin yakin'),
  v.metadata({ ref: 'DensityRange' })
)

export const DensityHourSchema = v.pipe(
  v.object({
    hour: v.pipe(v.number(), v.description('Jam 0 sampai 23, waktu Jakarta')),
    level: v.pipe(
      v.nullable(DensityRangeSchema),
      v.description('Null kalau tidak bisa diperkirakan, misalnya di luar jam layanan. Bukan berarti lengang')
    )
  }),
  v.title('DensityHour'),
  v.description('Perkiraan kepadatan di satu jam'),
  v.metadata({ ref: 'DensityHour' })
)

export const StationDensitySchema = v.pipe(
  v.object({
    day: v.pipe(v.picklist(['WD', 'SAT', 'SUN']), v.description('Hari yang dipakai: `WD` Senin-Jumat, `SAT` Sabtu, `SUN` Minggu')),
    hours: v.pipe(
      v.array(DensityHourSchema),
      v.description('24 jam, urut dari jam 0')
    )
  }),
  v.title('StationDensity'),
  v.description('Perkiraan kepadatan stasiun per jam. Bukan kondisi live'),
  v.metadata({ ref: 'StationDensity' })
)

export type DensityRange = v.InferOutput<typeof DensityRangeSchema>
export type StationDensity = v.InferOutput<typeof StationDensitySchema>

/** One scheduled departure. */
export const ScheduleSchema = v.pipe(
  v.object({
    tripNumber: v.pipe(
      v.nullable(v.string()),
      v.description('Nomor perjalanan dari operator. Null kalau tidak ada'),
      v.metadata({ examples: ['5198B'] })
    ),
    estimatedDeparture: v.pipe(v.string(), v.description('Jam berangkat, `HH:MM:SS` waktu Jakarta'), v.metadata({ examples: ['00:05:30'] })),
    boundFor: v.pipe(v.string(), v.description('Stasiun tujuan akhir'), v.metadata({ examples: ['Cikarang'] })),
    lineCode: v.string()
  }),
  v.title('Schedule'),
  v.description('Satu keberangkatan'),
  v.metadata({ ref: 'Schedule' })
)

/** A departure from the flat timetables, with the row's own fields. */
export const ScheduleRowSchema = v.pipe(
  v.object({
    id: v.pipe(
      v.string(),
      v.description('ID keberangkatan. Bisa berubah kalau jadwalnya diperbarui'),
      v.metadata({ examples: ['KCI-SUD-5198B'] })
    ),
    stationId: v.pipe(v.string(), v.description('Station ID tempat berangkat'), v.metadata({ examples: ['KCI-SUD'] })),
    ...ScheduleSchema.entries,
    // KCI's feed has no arrival per stop.
    estimatedArrival: v.pipe(
      v.string(),
      v.description('Buat KCI, jam tiba di stasiun tujuan akhir, bukan di stasiun ini. Buat operator lain, sama dengan `estimatedDeparture`'),
      v.metadata({ examples: ['01:02:00'] })
    ),
    dayMask: v.pipe(
      v.number(),
      v.description('Hari berlakunya dalam bitmask: 4 Senin-Jumat, 2 Sabtu, 1 Minggu dan libur nasional. 7 berarti tiap hari'),
      v.metadata({ examples: [7] })
    ),
    createdAt: v.pipe(v.string(), v.description('Waktu datanya dibuat, UTC'), v.metadata({ examples: ['2026-11-19 17:16:04'] })),
    updatedAt: v.pipe(v.string(), v.description('Waktu datanya terakhir diubah, UTC'), v.metadata({ examples: ['2026-11-19 17:16:04'] }))
  }),
  v.title('ScheduleRow'),
  v.description('Satu keberangkatan di daftar jadwal'),
  v.metadata({ ref: 'ScheduleRow' })
)

/** `[tripNumber, minutes]` for `?compact=1`, minutes since Jakarta midnight. */
export const CompactScheduleSchema = v.pipe(
  // Use an array, not v.tuple: its draft-07 output fails OpenAPI 3.1 validation.
  v.pipe(
    v.array(v.union([v.nullable(v.string()), v.number()])),
    v.length(2)
  ),
  v.title('CompactSchedule'),
  v.description('`[tripNumber, minutesSinceMidnight]`. Menitnya 0 sampai 1439 waktu Jakarta, nomornya null kalau tidak ada'),
  v.metadata({ examples: [['5198B', 5]] })
)

const directionGroup = <T extends v.GenericSchema>(schedules: T, title: string) => v.pipe(
  v.object({
    key: v.pipe(v.string(), v.description('Key yang stabil buat arah ini')),
    label: v.pipe(v.array(v.string()), v.description('Label arah berupa nama stasiun, gabungkan pakai " / "')),
    platformCode: v.pipe(
      v.nullable(v.string()),
      v.description('Peron. Null kalau belum diketahui')
    ),
    destinations: v.pipe(
      v.array(v.object({
        boundFor: v.pipe(v.string(), v.description('Stasiun tujuan akhir')),
        via: v.pipe(
          v.nullable(v.string()),
          v.description('Pembeda kalau tujuannya sama tapi lewat jalur lain')
        ),
        schedules: v.pipe(
          v.array(schedules),
          v.description('Keberangkatan ke tujuan ini, urut dari yang paling awal')
        )
      })),
      v.description('Satu entri per tujuan akhir')
    )
  }),
  v.title(title)
)

/** Departures grouped by line, direction, and destination for departure boards. */
export const GroupedTimetableSchema = v.pipe(
  v.object({
    line: v.pipe(LineKeySchema, v.description('Lin yang berangkat')),
    timetable: v.pipe(
      v.array(directionGroup(ScheduleSchema, 'TimetableDirectionGroup')),
      v.description('Satu entri per arah')
    )
  }),
  v.title('GroupedTimetable'),
  v.description('Jadwal satu lin, dikelompokkan per arah lalu per tujuan'),
  v.metadata({ ref: 'GroupedTimetable' })
)

/** The `?compact=1` variant: identical structure, tuple schedules. */
export const CompactGroupedTimetableSchema = v.pipe(
  v.object({
    line: v.pipe(LineKeySchema, v.description('Lin yang berangkat')),
    timetable: v.pipe(
      v.array(directionGroup(CompactScheduleSchema, 'CompactTimetableDirectionGroup')),
      v.description('Satu entri per arah')
    )
  }),
  v.title('CompactGroupedTimetable'),
  v.description('GroupedTimetable versi ringan, tiap keberangkatan jadi tuple `[tripNumber, minutesSinceMidnight]`'),
  v.metadata({ ref: 'CompactGroupedTimetable' })
)

export type Station = v.InferOutput<typeof StationSchema>
export type StationRef = v.InferOutput<typeof StationRefSchema>
export type ExitSign = v.InferOutput<typeof ExitSignSchema>
export type StationExit = v.InferOutput<typeof StationExitSchema>
export type Transfer = v.InferOutput<typeof TransferSchema>
export type InternalTransfer = v.InferOutput<typeof InternalTransferSchema>
export type ExternalTransfer = v.InferOutput<typeof ExternalTransferSchema>
export type Schedule = v.InferOutput<typeof ScheduleSchema>
export type ScheduleRow = v.InferOutput<typeof ScheduleRowSchema>
/** Restore the tuple type that CompactScheduleSchema widens. */
export type CompactSchedule = [tripNumber: string | null, minute: number]
export type GroupedTimetable = v.InferOutput<typeof GroupedTimetableSchema>
/** Retype `schedules` as CompactSchedule[]. */
type RawCompactGroupedTimetable = HexColored<v.InferOutput<typeof CompactGroupedTimetableSchema>>
export type CompactGroupedTimetable = Omit<RawCompactGroupedTimetable, 'timetable'> & {
  timetable: (Omit<RawCompactGroupedTimetable['timetable'][number], 'destinations'> & {
    destinations: (Omit<RawCompactGroupedTimetable['timetable'][number]['destinations'][number], 'schedules'> & {
      schedules: CompactSchedule[]
    })[]
  })[]
}
export type TimetableDirectionGroup = GroupedTimetable['timetable'][number]
export type CompactTimetableDirectionGroup = CompactGroupedTimetable['timetable'][number]
export type TimetableDestination = TimetableDirectionGroup['destinations'][number]
export type CompactTimetableDestination = CompactTimetableDirectionGroup['destinations'][number]
export type LineGroupedTimetable = GroupedTimetable[]
export type CompactLineGroupedTimetable = CompactGroupedTimetable[]

/** Aliases for the web app's names. */
export type LineTimetable = GroupedTimetable
export type CompactLineTimetable = CompactGroupedTimetable
