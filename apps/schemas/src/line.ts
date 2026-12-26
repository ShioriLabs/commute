import * as v from 'valibot'
import type { HexColored } from './common'
import { LineKeySchema, LineSchema, OperatorDetailSchema, OperatorSchema } from './common'

export const LineStationSchema = v.pipe(
  v.object({
    id: v.pipe(v.string(), v.metadata({ examples: ['KCI-SUD'] })),
    code: v.string(),
    name: v.pipe(v.string(), v.description('Nama yang ditampilkan ke penumpang')),
    stationNumber: v.pipe(
      v.string(),
      v.description('Nomor stasiun di lin ini'),
      v.metadata({ examples: ['C12'] })
    ),
    isInterchange: v.pipe(
      v.boolean(),
      v.description('True kalau bisa pindah ke lin lain')
    ),
    otherLines: v.pipe(
      v.array(LineKeySchema),
      v.description('Lin lain dari operator yang sama')
    ),
    transferLines: v.pipe(
      v.array(LineKeySchema),
      v.description('Lin operator lain yang bisa dicapai lewat transfer')
    )
  }),
  v.title('LineStation'),
  v.description('Satu stasiun di sepanjang lin'),
  v.metadata({ ref: 'LineStation' })
)

export const LineSegmentSchema = v.pipe(
  v.object({
    kind: v.pipe(
      v.picklist(['TRUNK', 'CONTINUATION', 'RAMP', 'LOOP']),
      v.description('`TRUNK` jalur utama, `CONTINUATION` terusan jalur utama, `RAMP` cabang samping, `LOOP` cabang yang menyatu lagi ke jalur utama'),
      v.metadata({ examples: ['TRUNK'] })
    ),
    joinsAtCode: v.pipe(
      v.nullable(v.string()),
      v.description('Kode stasiun tempat cabangnya berpisah. Null buat `TRUNK`')
    ),
    stations: v.array(LineStationSchema)
  }),
  v.title('LineSegment'),
  v.description('Satu ruas lin'),
  v.metadata({ ref: 'LineSegment' })
)

export const LineDetailSchema = v.pipe(
  v.object({
    operator: OperatorSchema,
    // Embed the full object; this endpoint describes the line itself.
    line: LineSchema,
    segments: v.pipe(
      v.array(LineSegmentSchema),
      v.description('Ruas-ruas lin. Lin lurus cuma punya satu `TRUNK`')
    )
  }),
  v.title('LineDetail'),
  v.description('Lin lengkap dengan ruas dan stasiunnya'),
  v.metadata({ ref: 'LineDetail' })
)

/** Line dictionary from /operators; other endpoints reference lines by key. */
export const OperatorWithLinesSchema = v.pipe(
  v.object({
    ...OperatorDetailSchema.entries,
    lines: v.array(LineSchema)
  }),
  v.title('OperatorWithLines'),
  v.description('Operator dengan semua linnya'),
  v.metadata({ ref: 'OperatorWithLines' })
)

export type LineStation = v.InferOutput<typeof LineStationSchema>
export type LineSegment = v.InferOutput<typeof LineSegmentSchema>
export type LineSegmentKind = LineSegment['kind']
export type LineDetail = HexColored<v.InferOutput<typeof LineDetailSchema>>
export type OperatorWithLines = HexColored<v.InferOutput<typeof OperatorWithLinesSchema>>

/** Aliases for the web app's names. */
export type LineDetailStation = LineStation
export type LineDetailSegment = LineSegment
