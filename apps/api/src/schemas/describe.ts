import { describeRoute, resolver } from 'hono-openapi'
import * as v from 'valibot'
import { Envelope, ErrorResponseSchema } from '@commute/schemas'

// Helpers for route annotations.

// `Internal` only ever appears in /_internal/openapi.json: the public document
// excludes every route that carries it.
type Tag = 'Stasiun' | 'Pumpunan Moda' | 'Lin' | 'Tarif' | 'Operator' | 'Internal'

/** Set `target`, or tuples come out as draft-07 and fail OpenAPI 3.1. */
const json = (schema: v.GenericSchema) => ({
  'application/json': { schema: resolver(schema, { target: 'draft-2020-12' }) }
})

interface DocOptions {
  summary: string
  description?: string
  tag: Tag
  /** Body inside `data`. */
  data: v.GenericSchema
  /** Error statuses and what they mean. */
  errors?: Partial<Record<400 | 404 | 500, string>>
  parameters?: unknown[]
}

export function doc({ summary, description, tag, data, errors, parameters }: DocOptions) {
  const responses = {
    200: { description: 'Berhasil', content: json(Envelope(data)) },
    ...Object.fromEntries(
      Object.entries(errors ?? {}).map(([status, message]) => [
        status,
        { description: message, content: json(ErrorResponseSchema) }
      ])
    )
  }

  return describeRoute({
    summary,
    ...(description ? { description } : {}),
    tags: [tag],
    ...(parameters ? { parameters } : {}),
    responses
  } as Parameters<typeof describeRoute>[0])
}

/** A path parameter. */
export function pathParam(name: string, description: string, example: string) {
  return {
    in: 'path',
    name,
    required: true,
    schema: { type: 'string', examples: [example] },
    description
  }
}

export function queryParam(name: string, description: string, example?: string) {
  return {
    in: 'query',
    name,
    required: false,
    schema: { type: 'string', ...(example ? { examples: [example] } : {}) },
    description
  }
}

export const operatorParam = pathParam('operator', 'Kode operator dari `/operators`', 'KCI')
export const stationCodeParam = pathParam('stationCode', 'Kode stasiun, bukan station ID lengkap', 'SUD')

/** Departure window params, shared by the timetable endpoints. */
export const timeWindowParams = [
  queryParam('from', 'Mulai dari jam berapa, `HH:MM` waktu Jakarta. Dibulatkan ke bawah, jadi `12:13` dihitung `12:00`', '12:00'),
  queryParam('to', 'Sampai jam berapa, `HH:MM`. Dibulatkan ke akhir jam, jadi `15:18` dihitung `15:59`. Boleh lebih kecil dari `from` buat lewat tengah malam, dan kalau sama hasilnya sehari penuh', '15:00')
]
