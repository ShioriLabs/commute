import { AMENITY_TYPES, OPERATORS, REGIONS } from '@commute/constants'
import type { AmenityType as ConstantAmenityType, Operator as OperatorCodeConst, RegionCode as RegionCodeConst } from '@commute/constants'
import * as v from 'valibot'

/*
 * Shared Valibot schemas for Commute API response shapes.
 *
 * apps/api feeds them into /openapi.json; apps/web imports the inferred types
 * (`import type { Station }`) to keep Valibot out of the browser bundle unless
 * a caller runs `v.parse`.
 *
 * Routes do not validate their own responses against these schemas. On any
 * mismatch, treat the handler as canonical and update the schema
 * (checked against production by schemas.live.test.ts).
 *
 * Enums derive from @commute/constants so new operators, regions, or amenities
 * stay in sync with OpenAPI docs.
 */

// Cast back to the constant key unions because Object.keys widens to string[].
const operatorCodes = Object.keys(OPERATORS).filter(code => code !== 'NUL') as Exclude<OperatorCodeConst, 'NUL'>[]
const regionCodes = Object.keys(REGIONS).filter(code => code !== 'NUL') as Exclude<RegionCodeConst, 'NUL'>[]
const amenityTypes = Object.keys(AMENITY_TYPES) as ConstantAmenityType[]

/*
 * Formats code-to-label pairs from @commute/constants for OpenAPI descriptions
 * so opaque codes are explained inline without manual duplication.
 */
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

/*
 * Mode of transport named after GTFS `route_type` (RAIL = 2, SUBWAY = 1,
 * TRAM = 0, BUS = 3, MONORAIL = 12). Uses names instead of integers for readability.
 */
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

/*
 * Operator with GTFS `agency.txt` fields, returned by /operators.
 * Kept separate from OperatorSchema so embedded references omit agency metadata.
 * Spread into OperatorWithLines (no `ref` metadata) so fields appear inline
 * instead of behind a second schema component.
 */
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
    /*
     * Optional because `Line` is the shape every producer of a line uses, and
     * not all of them carry a mode: /_internal/searchables ships a trimmed
     * SearchableLine for the roundel and has no reason to know the mode. The
     * line dictionary from /operators always sets it (utils/line.ts fills it
     * from the operator), which is where a client should resolve modes anyway.
     */
    mode: v.optional(TransitModeSchema),
    /*
     * Optional for the same reason as `mode`: trimmed producers of a Line
     * (SearchableLine) have no use for it. The dictionary from /operators
     * always sets it.
     */
    searchable: v.optional(v.pipe(
      v.boolean(),
      v.description('False kalau lin ini cuma dipakai buat routing dan sengaja disembunyikan dari pencarian dan sitemap. Lin seperti ini tetap ada di kamus lin, karena stasiun masih merujuk ke sana, tapi halaman detailnya belum tersedia.')
    ))
  }),
  v.title('Line'),
  v.description('Satu lin, dengan kode dan warna yang dipakai di roundel-nya.'),
  v.metadata({ ref: 'Line' })
)

/*
 * Line reference formatted as `OPERATOR:CODE`. Resolve name and colour against
 * `/operators` instead of repeating Line objects across responses. Operator
 * prefix is required because line codes are only unique per operator (e.g.
 * TransJakarta corridors are bare numerals).
 */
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

/*
 * Success envelope (`status` mirrors HTTP status). Omits `error` so OpenAPI
 * 200 schemas do not advertise an `error` property that 2xx responses never
 * return; 4xx/5xx responses use ErrorResponseSchema.
 */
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
/*
 * Narrows `colorCode` to `#${string}` at the type level only. Using `v.custom`
 * in the schema would drop `"type": "string"` from OpenAPI output. Applied
 * recursively because `Line` is nested inside Station, Hub, LineDetail, and the
 * searchables index.
 */
export type HexColored<T> =
  // Tuples first: the array branch below would widen a fixed-length tuple like
  // CompactSchedule ([string | null, number]) into a plain array.
  T extends readonly [unknown, ...unknown[]] ? { [K in keyof T]: HexColored<T[K]> }
    : T extends (infer U)[] ? HexColored<U>[]
      : T extends object
        ? { [K in keyof T]: K extends 'colorCode' ? `#${string}` : HexColored<T[K]> }
        : T

export type Line = HexColored<v.InferOutput<typeof LineSchema>>
export type LineKey = v.InferOutput<typeof LineKeySchema>
export type APIError = v.InferOutput<typeof ErrorSchema>
export type ErrorResponse = v.InferOutput<typeof ErrorResponseSchema>

/*
 * Client-side response envelope as a discriminated union: the API returns
 * either `data` or `error`. `error?: never` (and `data?: never`) prevents
 * objects carrying both fields from matching.
 *
 * Optional chaining (`response.data?.name`) still works without narrowing.
 * Mirrors apps/api/src/models/response.ts.
 */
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
