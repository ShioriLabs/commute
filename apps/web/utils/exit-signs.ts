import type { ExitSign } from '@commute/schemas'

/**
 * Sort an exit's lines: streets ("Jl.", "Gg."), landmarks, then connections (`kind`). Keep the
 * printed order in each.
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
