import * as v from 'valibot'
import { LineKeySchema } from './common'
import { StationRefSchema } from './station'

export const HubSchema = v.pipe(
  v.object({
    id: v.pipe(v.string(), v.metadata({ examples: ['HUB-DKA'] })),
    slug: v.pipe(
      v.string(),
      v.description('Slug buat URL. Bisa berubah, pakai `id` kalau butuh yang stabil'),
      v.metadata({ examples: ['dukuh-atas'] })
    ),
    name: v.pipe(v.string(), v.metadata({ examples: ['Dukuh Atas'] })),
    kind: v.pipe(
      v.picklist(['hub', 'integrated', 'directional']),
      v.description('`hub` beberapa stasiun dalam satu kompleks, `integrated` satu tempat yang datanya terpisah per operator, `directional` satu halte yang dipisah per arah. `directional` tidak muncul di `/hubs`, tapi bisa diambil lewat slug'),
      v.metadata({ examples: ['hub'] })
    ),
    heroImage: v.pipe(
      v.nullable(v.string()),
      v.description('Foto kompleksnya')
    ),
    lines: v.pipe(
      v.array(LineKeySchema),
      v.description('Semua lin yang bisa dinaiki dari sini')
    ),
    // References only, to keep the payload small.
    members: v.pipe(
      v.array(StationRefSchema),
      v.description('Stasiun di dalamnya')
    )
  }),
  v.title('Hub'),
  v.description('Beberapa stasiun yang saling terhubung dan dianggap satu tempat'),
  v.metadata({ ref: 'Hub' })
)

export type Hub = v.InferOutput<typeof HubSchema>
export type HubKind = Hub['kind']
