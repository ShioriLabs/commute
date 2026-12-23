import type { Point } from '../model/types'
import { add, cross, dot, right, sub, unit } from './path'

export interface Vertex {
  at: Point
  /** The way the line should leave here. */
  out: Point
  /** Rounding: corners sharing a key turn around one centre. */
  corner?: { key: string, inner: number, minimum: number }
  /** Index into stops, when this vertex decides that stop's position. */
  stop?: number
}

const EPS = 1e-6
const MOST_STEPS = 60

/**
 * Beside others, a line's corners sit away from the grid, and on short track
 * they can land past each other. The stretch between them would then run
 * backwards, so it is dropped and the track on either side joined instead.
 */
export function unfold(vertices: Vertex[], radius: number) {
  for (let step = 0; step < MOST_STEPS; step++) {
    const i = shortestFold(vertices)
    if (i < 0) break
    const [a, b] = [vertices[i], vertices[i + 1]]
    const joined = join(vertices[i - 1].out, a, b, radius)
    if (!joined) break
    vertices.splice(i, 2, ...joined)
  }
}

function shortestFold(vertices: Vertex[]): number {
  let [found, least] = [-1, Infinity]
  // The first and last vertices are where the line ends, so they stay.
  for (let i = 1; i < vertices.length - 2; i++) {
    const length = dot(sub(vertices[i + 1].at, vertices[i].at), vertices[i].out)
    if (length < -EPS && -length < least) [found, least] = [i, -length]
  }
  return found
}

/** What replaces two corners, given the way the line arrives; null if it turns straight back. */
function join(arrive: Point, a: Vertex, b: Vertex, radius: number): Vertex[] | null {
  const leave = b.out
  const across = sub(b.at, a.at)
  const turn = cross(arrive, leave)
  const key = [a.corner?.key, b.corner?.key].sort().join('+')
  if (Math.abs(turn) > EPS) {
    const at = add(a.at, arrive, cross(across, leave) / turn)
    const side = Math.sign(turn)
    const like = Math.sign(cross(arrive, a.out)) === side ? a : b
    return [{ at, out: leave, corner: { key, inner: like.corner?.inner ?? 0, minimum: Math.max(radius, like.corner?.minimum ?? 0) } }]
  }
  if (dot(arrive, leave) < 0) return null
  const sideways = dot(across, right(arrive))
  if (Math.abs(sideways) < EPS) return []
  // Parallel but apart: cross over at 45 degrees, halfway between the two.
  const reach = Math.abs(sideways) / 2
  const middle = dot(across, arrive) / 2
  const from = add(a.at, arrive, middle - reach)
  const to = add(add(a.at, arrive, middle + reach), right(arrive), sideways)
  const corner = (end: string) => ({ key: `${key}~${end}`, inner: 0, minimum: radius })
  return [{ at: from, out: unit(sub(to, from)), corner: corner('start') }, { at: to, out: leave, corner: corner('end') }]
}
