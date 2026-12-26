import * as v from 'valibot'
import type { HexColored } from './common'
import { OperatorCodeSchema } from './common'

// Search index from /_internal/searchables. Not in the public OpenAPI spec.

export const SearchableTypeSchema = v.picklist(['STATION', 'LINE', 'HUB'])

/** Fields common to every entry. */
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
  v.title('SearchableStation')
)

export const SearchableHubSchema = v.pipe(
  v.object({
    ...searchableBase,
    type: v.literal('HUB'),
    // No `operator`: one pumpunan moda can span several.
    lineKeys: v.pipe(v.array(v.string()), v.description(`Gabungan lin dari semua anggotanya. ${lineKeysDescription}`))
  }),
  v.title('SearchableHub')
)

export const SearchableLineEntrySchema = v.pipe(
  v.object({
    ...searchableBase,
    type: v.literal('LINE'),
    operator: OperatorCodeSchema,
    // One key, not an array: a LINE entry is one line.
    lineKey: v.pipe(v.string(), v.description(`Lin yang diwakili entri ini. ${lineKeysDescription}`))
  }),
  // Title 'SearchableLine' belongs to the dictionary entry below.
  v.title('SearchableLineEntry')
)

/** Discriminate on `type`. Add `OPERATOR` once an endpoint produces it. */
export const SearchableSchema = v.pipe(
  v.variant('type', [SearchableStationSchema, SearchableHubSchema, SearchableLineEntrySchema]),
  v.title('Searchable')
)

export const SearchableLineSchema = v.pipe(
  v.object({
    name: v.string(),
    lineCode: v.pipe(v.string(), v.description('Kode polosnya, buat ditulis di dalam roundel. Key kamusnya sendiri pakai awalan operator.')),
    colorCode: v.string(),
    operator: OperatorCodeSchema
  }),
  v.title('SearchableLine')
)

export const SearchableIndexSchema = v.pipe(
  v.object({
    lines: v.pipe(
      v.record(v.string(), SearchableLineSchema),
      v.description('Every line referenced by any item, keyed "OPERATOR:CODE" and sent once rather than repeated per entry.')
    ),
    items: v.array(SearchableSchema)
  }),
  v.title('SearchableIndex')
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
