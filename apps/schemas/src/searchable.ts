import * as v from 'valibot'
import type { HexColored } from './common'
import { OperatorCodeSchema } from './common'

// Search index from /_internal/searchables. Not in the public OpenAPI spec; the `ref`s name its
// components in the internal one, which the Android models are generated from.

export const SearchableTypeSchema = v.picklist(['STATION', 'LINE', 'HUB'])

/** Fields common to every entry. */
const searchableBase = {
  title: v.pipe(v.string(), v.metadata({ examples: ['Dukuh Atas'] })),
  to: v.pipe(v.string(), v.description('Link relatif di aplikasi'), v.metadata({ examples: ['/stations/KCI/AC'] })),
  keywords: v.pipe(
    v.array(v.string()),
    v.description('Kata kunci pencarian dalam huruf kecil, termasuk yang tidak ada di judul seperti kode stasiun anggota')
  ),
  subtitle: v.optional(v.string()),
  data: v.pipe(
    v.optional(v.record(v.string(), v.string())),
    v.description('ID data aslinya: `station-id` atau `hub-id`. Halte yang digabung juga punya `station-ids`, dipisah koma, yang utama di depan')
  ),
  score: v.pipe(
    v.optional(v.number()),
    v.description('Seberapa ramai, 0 sampai 100. Tidak dikirim kalau 0, jadi baca pakai `?? 0`')
  )
}

const lineKeysDescription = 'Key ke `lines` di response ini, misalnya `KCI:C`'

export const SearchableStationSchema = v.pipe(
  v.object({
    ...searchableBase,
    type: v.literal('STATION'),
    operator: OperatorCodeSchema,
    lineKeys: v.pipe(v.array(v.string()), v.description(`Lin yang berhenti di sini. ${lineKeysDescription}`))
  }),
  v.title('SearchableStation'),
  v.metadata({ ref: 'SearchableStation' })
)

export const SearchableHubSchema = v.pipe(
  v.object({
    ...searchableBase,
    type: v.literal('HUB'),
    // No `operator`: one pumpunan moda can span several.
    lineKeys: v.pipe(v.array(v.string()), v.description(`Lin dari semua anggotanya. ${lineKeysDescription}`))
  }),
  v.title('SearchableHub'),
  v.metadata({ ref: 'SearchableHub' })
)

export const SearchableLineEntrySchema = v.pipe(
  v.object({
    ...searchableBase,
    type: v.literal('LINE'),
    operator: OperatorCodeSchema,
    // One key, not an array: a LINE entry is one line.
    lineKey: v.pipe(v.string(), v.description(`Lin di entri ini. ${lineKeysDescription}`))
  }),
  // Title 'SearchableLine' belongs to the dictionary entry below.
  v.title('SearchableLineEntry'),
  v.metadata({ ref: 'SearchableLineEntry' })
)

/** Discriminate on `type`. Add `OPERATOR` once an endpoint produces it. */
export const SearchableSchema = v.pipe(
  v.variant('type', [SearchableStationSchema, SearchableHubSchema, SearchableLineEntrySchema]),
  v.title('Searchable'),
  v.metadata({ ref: 'Searchable' })
)

export const SearchableLineSchema = v.pipe(
  v.object({
    name: v.string(),
    lineCode: v.pipe(v.string(), v.description('Kode lin tanpa operator, buat ditulis di roundel')),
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
      v.description('Semua lin yang dipakai di `items`, dengan key `OPERATOR:CODE`')
    ),
    items: v.array(SearchableSchema)
  }),
  v.title('SearchableIndex'),
  v.metadata({ ref: 'SearchableIndex' })
)

export type SearchableType = v.InferOutput<typeof SearchableTypeSchema>
export type SearchableLine = HexColored<v.InferOutput<typeof SearchableLineSchema>>
export type SearchableIndex = HexColored<v.InferOutput<typeof SearchableIndexSchema>>

/** Wire shapes; the client resolves them to `Searchable`. */
export type RawSearchableStation = v.InferOutput<typeof SearchableStationSchema>
export type RawSearchableHub = v.InferOutput<typeof SearchableHubSchema>
export type RawSearchableLine = v.InferOutput<typeof SearchableLineEntrySchema>
export type RawSearchable = v.InferOutput<typeof SearchableSchema>

/** Client shapes, with `lines`/`line` filled from the dictionary. */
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
