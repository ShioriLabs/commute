import { AMENITY_TYPES, OPERATORS, REGIONS } from '@commute/constants'
import type { AmenityType as ConstantAmenityType, Operator as OperatorCodeConst, RegionCode as RegionCodeConst } from '@commute/constants'
import * as v from 'valibot'

// Shared response schemas. On a mismatch, treat the handler as canonical and fix the schema.

/** Cast back to the key unions; Object.keys widens to string[]. */
const operatorCodes = Object.keys(OPERATORS).filter(code => code !== 'NUL') as Exclude<OperatorCodeConst, 'NUL'>[]
const regionCodes = Object.keys(REGIONS).filter(code => code !== 'NUL') as Exclude<RegionCodeConst, 'NUL'>[]
const amenityTypes = Object.keys(AMENITY_TYPES) as ConstantAmenityType[]

/** Format code-to-label pairs for OpenAPI descriptions. */
const glossary = (labels: Record<string, string>, codes: readonly string[]): string =>
  codes.map(code => `\`${code}\`: ${labels[code] ?? code}`).join(' · ')

const NAMED = <T extends Record<string, { name: string }>>(source: T): Record<string, string> =>
  Object.fromEntries(Object.entries(source).map(([code, { name }]) => [code, name]))

export const OperatorCodeSchema = v.pipe(
  v.picklist(operatorCodes),
  v.title('Operator code'),
  v.description(
    `Operator transit. ${glossary(NAMED(OPERATORS), operatorCodes)}. `
    + '`NUL` cuma placeholder internal dan tidak pernah muncul di response.'
  ),
  v.metadata({ examples: ['KCI', 'MRTJ'] })
)

export const RegionCodeSchema = v.pipe(
  v.picklist(regionCodes),
  v.title('Region code'),
  v.description(
    `Wilayah, dinamai dari kode IATA bandara besar terdekat. ${glossary(NAMED(REGIONS), regionCodes)}.`
  ),
  v.metadata({ examples: ['CGK'] })
)

export const AmenityTypeSchema = v.pipe(
  v.picklist(amenityTypes),
  v.title('Amenity type'),
  v.description(`Fasilitas yang ada di stasiun. ${glossary(AMENITY_TYPES, amenityTypes)}.`),
  v.metadata({ examples: ['TOILET', 'ELEVATOR_PAID'] })
)

export const AmenitySchema = v.pipe(
  v.object({
    type: AmenityTypeSchema,
    // Free-text qualifier, e.g. which concourse a lift serves.
    text: v.optional(v.string())
  }),
  v.title('Amenity'),
  v.description('Satu fasilitas yang ada di stasiun, kadang dengan keterangan lokasinya.'),
  v.metadata({ ref: 'Amenity' })
)

/** Transport mode, named after GTFS `route_type`. */
export const TransitModeSchema = v.pipe(
  v.picklist(['RAIL', 'SUBWAY', 'TRAM', 'BUS', 'MONORAIL']),
  v.title('TransitMode'),
  v.description('Moda transportasinya, mengikuti `route_type` di GTFS: `RAIL` (2), `SUBWAY` (1), `TRAM` (0), `BUS` (3), `MONORAIL` (12).'),
  v.metadata({ examples: ['RAIL'], ref: 'TransitMode' })
)

export const OperatorSchema = v.pipe(
  v.object({
    code: OperatorCodeSchema,
    name: v.pipe(v.string(), v.metadata({ examples: ['Commuter Line'] }))
  }),
  v.title('Operator'),
  v.description('Operator transit yang menjalankan lin dan stasiun.'),
  v.metadata({ ref: 'Operator' })
)

/** Operator with GTFS `agency.txt` fields, returned by /operators. */
export const OperatorDetailSchema = v.pipe(
  v.object({
    code: OperatorCodeSchema,
    name: v.pipe(v.string(), v.metadata({ examples: ['Commuter Line'] })),
    url: v.pipe(
      v.string(),
      v.description('Situs resmi operatornya. Sama dengan `agency_url` di GTFS.'),
      v.metadata({ examples: ['https://kci.id/'] })
    ),
    timezone: v.pipe(
      v.string(),
      v.description('Zona waktu yang dipakai semua jadwal operator ini. Sama dengan `agency_timezone` di GTFS, dan selalu `Asia/Jakarta` di sini.'),
      v.metadata({ examples: ['Asia/Jakarta'] })
    ),
    lang: v.pipe(
      v.string(),
      v.description('Bahasa yang dipakai buat nama stasiun dan lin. Sama dengan `agency_lang` di GTFS.'),
      v.metadata({ examples: ['id'] })
    ),
    mode: TransitModeSchema
  }),
  v.title('OperatorDetail'),
  v.description('Operator transit lengkap dengan metadata gaya GTFS `agency.txt`.')
)

export const LineSchema = v.pipe(
  v.object({
    name: v.pipe(v.string(), v.metadata({ examples: ['Lin Cikarang'] })),
    lineCode: v.pipe(v.string(), v.metadata({ examples: ['C'] })),
    colorCode: v.pipe(
      v.string(),
      v.description('Warna hex buat roundel dan branding lin ini.'),
      v.metadata({ examples: ['#25B8EB'] })
    ),
    // Resolve from /operators when absent; trimmed producers omit it.
    mode: v.optional(TransitModeSchema),
    // Resolve from /operators when absent; trimmed producers omit it.
    searchable: v.optional(v.pipe(
      v.boolean(),
      v.description('False kalau lin ini cuma dipakai buat routing dan sengaja disembunyikan dari pencarian dan sitemap. Lin seperti ini tetap ada di kamus lin, karena stasiun masih merujuk ke sana, tapi halaman detailnya belum tersedia.')
    ))
  }),
  v.title('Line'),
  v.description('Satu lin, dengan kode dan warna yang dipakai di roundel-nya.'),
  v.metadata({ ref: 'Line' })
)

/** `OPERATOR:CODE`, resolved against `/operators`. Codes are only unique per operator. */
export const LineKeySchema = v.pipe(
  v.string(),
  v.title('Line key'),
  v.description('`OPERATOR:CODE`, dicocokkan ke kamus lin dari `/operators`.'),
  v.metadata({ examples: ['KCI:C', 'MRTJ:M'] })
)

export const ErrorSchema = v.pipe(
  v.object({
    code: v.pipe(
      v.string(),
      v.description('Kode error yang bisa dibaca mesin, misalnya `SAME_STATION`, `NOT_FOUND`.'),
      v.metadata({ examples: ['NOT_FOUND'] })
    ),
    message: v.pipe(v.string(), v.metadata({ examples: ['Not found'] }))
  }),
  v.title('Error'),
  v.description('Isi `error` waktu request-nya gagal.'),
  v.metadata({ ref: 'Error' })
)

/** Success envelope. Omits `error` so OpenAPI 200s don't advertise it. */
export function Envelope<T extends v.GenericSchema>(data: T) {
  return v.object({
    status: v.pipe(v.number(), v.description('Sama dengan HTTP status code-nya.'), v.metadata({ examples: [200] })),
    data
  })
}

/** Envelope for a failure: `error` set, `data` absent. */
export const ErrorResponseSchema = v.pipe(
  v.object({
    status: v.pipe(v.number(), v.metadata({ examples: [404] })),
    error: ErrorSchema
  }),
  v.title('ErrorResponse')
)

export type OperatorCode = v.InferOutput<typeof OperatorCodeSchema>
export type RegionCode = v.InferOutput<typeof RegionCodeSchema>
export type AmenityType = v.InferOutput<typeof AmenityTypeSchema>
export type Amenity = v.InferOutput<typeof AmenitySchema>
export type Operator = v.InferOutput<typeof OperatorSchema>
/** Narrow `colorCode` to `#${string}` in types only; `v.custom` would drop it from OpenAPI. */
export type HexColored<T> =
  // Match tuples first, or the array branch widens them.
  T extends readonly [unknown, ...unknown[]] ? { [K in keyof T]: HexColored<T[K]> }
    : T extends (infer U)[] ? HexColored<U>[]
      : T extends object
        ? { [K in keyof T]: K extends 'colorCode' ? `#${string}` : HexColored<T[K]> }
        : T

export type Line = HexColored<v.InferOutput<typeof LineSchema>>
export type LineKey = v.InferOutput<typeof LineKeySchema>
export type APIError = v.InferOutput<typeof ErrorSchema>
export type ErrorResponse = v.InferOutput<typeof ErrorResponseSchema>

/** Response envelope: either `data` or `error`, never both. Mirror apps/api/src/models/response.ts. */
export interface SuccessResponse<T = unknown> {
  status: number
  data: T
  error?: never
}

export interface FailureResponse {
  status: number
  data?: never
  error: APIError
}

export type StandardResponse<T = unknown> = SuccessResponse<T> | FailureResponse
