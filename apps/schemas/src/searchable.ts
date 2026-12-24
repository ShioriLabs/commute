import * as v from 'valibot'
import type { HexColored } from './common'
import { OperatorCodeSchema } from './common'

/*
 * Prebuilt search index served by GET /_internal/searchables.
 *
 * Excluded from the public OpenAPI spec (`_internal` targets
 * commute.shiorilabs.id's search sheet and has no compatibility guarantee),
 * defined here so producer and consumer share the schema.
 *
 * The `ref` metadata below names these as components in
 * /_internal/openapi.json, which Commute's own clients generate models from.
 * None of it reaches /openapi.json: a component is only emitted for a schema
 * some described route uses, and that document describes no route here.
 */

export const SearchableTypeSchema = v.picklist(['STATION', 'LINE', 'HUB'])

/*
 * Common fields for all searchable entries. Type-specific fields (lines,
 * operator) are on the variants below.
 */
const searchableBase = {
  title: v.pipe(v.string(), v.metadata({ examples: ['Dukuh Atas'] })),
  to: v.pipe(v.string(), v.description('Link relatif ke aplikasi buat hasil ini.'), v.metadata({ examples: ['/stations/KCI/AC'] })),
  keywords: v.pipe(
    v.array(v.string()),
    v.description('Target pencocokan dalam huruf kecil. Dibuat di server karena sebagiannya tidak bisa diturunkan dari judul saja, seperti kode stasiun anggota pumpunan moda dan nama halte berarah yang sudah digabung.')
  ),
  subtitle: v.optional(v.string()),
  data: v.pipe(
    v.optional(v.record(v.string(), v.string())),
    v.description('Identifier buat data aslinya, `station-id` atau `hub-id`. Halte berarah yang digabung juga bawa `station-ids`: semua anggotanya, dipisah koma, primary di depan. Cuma ada kalau memang ada yang digabung.')
  ),
  score: v.pipe(
    v.optional(v.number()),
    v.description('Seberapa ramai (0-100): jumlah penumpang beneran kalau operatornya merilis, selain itu perkiraan dari frekuensi kereta dan bentuk jaringan. Tidak dikirim kalau nilainya 0, jadi baca pakai `?? 0`.')
  )
}

const lineKeysDescription = 'Key ke kamus `lines` di response ini, pakai awalan operator ("KCI:C").'

export const SearchableStationSchema = v.pipe(
  v.object({
    ...searchableBase,
    type: v.literal('STATION'),
    operator: OperatorCodeSchema,
    lineKeys: v.pipe(v.array(v.string()), v.description(`Lin yang berhenti di stasiun ini. ${lineKeysDescription}`))
  }),
  v.title('SearchableStation'),
  v.metadata({ ref: 'SearchableStation' })
)

export const SearchableHubSchema = v.pipe(
  v.object({
    ...searchableBase,
    type: v.literal('HUB'),
    // No `operator`: one pumpunan moda can span several.
    lineKeys: v.pipe(v.array(v.string()), v.description(`Gabungan lin dari semua anggotanya. ${lineKeysDescription}`))
  }),
  v.title('SearchableHub'),
  v.metadata({ ref: 'SearchableHub' })
)

export const SearchableLineEntrySchema = v.pipe(
  v.object({
    ...searchableBase,
    type: v.literal('LINE'),
    operator: OperatorCodeSchema,
    // Singular because a LINE entry represents one line (a 1-element array
    // previously let a consumer accidentally read line fields off the array).
    lineKey: v.pipe(v.string(), v.description(`Lin yang diwakili entri ini. ${lineKeysDescription}`))
  }),
  // Title 'SearchableLine' belongs to the dictionary entry below.
  v.title('SearchableLineEntry'),
  v.metadata({ ref: 'SearchableLineEntry' })
)

/*
 * Discriminated on `type`. Splitting the old `body` field into `lineKeys`
 * (STATION/HUB) and `lineKey` (LINE) prevents reading `.colorCode` off an array
 * for LINE entries (which crashed the search sheet).
 *
 * `OPERATOR` is omitted until an endpoint produces it.
 */
export const SearchableSchema = v.pipe(
  v.variant('type', [SearchableStationSchema, SearchableHubSchema, SearchableLineEntrySchema]),
  v.title('Searchable'),
  v.metadata({ ref: 'Searchable' })
)

export const SearchableLineSchema = v.pipe(
  v.object({
    name: v.string(),
    lineCode: v.pipe(v.string(), v.description('Kode polosnya, buat ditulis di dalam roundel. Key kamusnya sendiri pakai awalan operator.')),
    colorCode: v.string(),
    operator: OperatorCodeSchema
  }),
  v.title('SearchableLine'),
  v.metadata({ ref: 'SearchableLine' })
)

export const SearchableIndexSchema = v.pipe(
  v.object({
    lines: v.pipe(
      v.record(v.string(), SearchableLineSchema),
      v.description('Every line referenced by any item, keyed "OPERATOR:CODE" and sent once rather than repeated per entry.')
    ),
    items: v.array(SearchableSchema)
  }),
  v.title('SearchableIndex'),
  v.metadata({ ref: 'SearchableIndex' })
)

export type SearchableType = v.InferOutput<typeof SearchableTypeSchema>
export type SearchableLine = HexColored<v.InferOutput<typeof SearchableLineSchema>>
export type SearchableIndex = HexColored<v.InferOutput<typeof SearchableIndexSchema>>

/* Wire shapes with dictionary keys; resolved to `Searchable` on the client. */
export type RawSearchableStation = v.InferOutput<typeof SearchableStationSchema>
export type RawSearchableHub = v.InferOutput<typeof SearchableHubSchema>
export type RawSearchableLine = v.InferOutput<typeof SearchableLineEntrySchema>
export type RawSearchable = v.InferOutput<typeof SearchableSchema>

/*
 * Client-resolved shapes with `lines`/`line` populated from the dictionary.
 * Discriminated union so narrowing on `type` fixes available fields (STATION
 * has one operator, HUB has none, LINE has one `line`).
 */
export type ResolvedSearchableStation =
  Omit<RawSearchableStation, 'lineKeys'> & { lines: SearchableLine[] }
export type ResolvedSearchableHub =
  Omit<RawSearchableHub, 'lineKeys'> & { lines: SearchableLine[] }
export type ResolvedSearchableLine =
  Omit<RawSearchableLine, 'lineKey'> & { line: SearchableLine }

export type Searchable =
  | ResolvedSearchableStation
  | ResolvedSearchableHub
  | ResolvedSearchableLine
