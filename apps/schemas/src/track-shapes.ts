import * as v from 'valibot'

/** Hop shapes from GET /_internal/track-shapes. See docs/track-shapes.md. */
export const TrackShapesSchema = v.pipe(
  v.object({
    version: v.pipe(
      v.string(),
      v.description('Berubah kalau ada bentuk jalur yang berubah. Cuma buat dibandingkan, jangan di-parse'),
      v.metadata({ examples: ['3f9a1c07'] })
    ),
    attribution: v.pipe(
      v.string(),
      v.description('Atribusi yang wajib ditampilkan')
    ),
    shapes: v.pipe(
      v.record(v.string(), v.string()),
      v.description('Bentuk jalur antar stasiun, dengan key `{dari}>{ke}` pakai station ID. Nilainya encoded polyline Google, presisi 5. Kalau tidak ada, pakai garis lurus'),
      v.metadata({ examples: [{ 'KCI-MRI>KCI-TEB': 'v_ve@yfmjS...' }] })
    )
  }),
  v.title('TrackShapes'),
  v.description('Bentuk jalur antar stasiun'),
  v.metadata({ ref: 'TrackShapes' })
)

export type TrackShapes = v.InferOutput<typeof TrackShapesSchema>
