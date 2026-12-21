import type { ExitSign } from '@commute/schemas'

/*
 * An exit board's lines sorted the way a rider reads one: the streets this
 * exit opens onto, what stands near it, then what it connects to.
 *
 * Connections are explicit in the data (`kind`). Streets are not, so they are
 * told apart by their printed prefix, "Jl." or "Gg.", which is how the exits
 * are entered. Anything else without a kind is a landmark.
 *
 * Within each group the printed order holds.
 */
export interface ExitSignGroups {
  streets: ExitSign[]
  landmarks: ExitSign[]
  connections: ExitSign[]
}

const STREET_PREFIX = /^(Jl|Gg)\.\s/

export function isStreetSign(sign: ExitSign): boolean {
  return !sign.kind && STREET_PREFIX.test(sign.text.trim())
}

export function groupExitSigns(signs: readonly ExitSign[]): ExitSignGroups {
  const groups: ExitSignGroups = { streets: [], landmarks: [], connections: [] }
  for (const sign of signs) {
    if (sign.kind) groups.connections.push(sign)
    else if (isStreetSign(sign)) groups.streets.push(sign)
    else groups.landmarks.push(sign)
  }
  return groups
}
