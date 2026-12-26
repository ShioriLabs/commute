/**
 * Compare a corridor's artwork colour to a line's brand colour. The two palettes differ, so allow a
 * tolerance.
 */

/** The worst difference in one channel, 0 to 255. Keep in step with build-map-skeleton.ts. */
export function channelDistance(a: string, b: string): number {
  let worst = 0
  for (let i = 1; i < 7; i += 2) {
    const av = parseInt(a.slice(i, i + 2), 16)
    const bv = parseInt(b.slice(i, i + 2), 16)
    if (!Number.isFinite(av) || !Number.isFinite(bv)) return 255
    worst = Math.max(worst, Math.abs(av - bv))
  }
  return worst
}

/**
 * How far artwork may drift from the brand, per channel. The worst real drift is 37. Never use it
 * to tell two reds apart, and always fall back to matching without colour.
 */
export const CORRIDOR_COLOUR_TOLERANCE = 72

export function colourMatches(
  corridorColour: string | null,
  lineColour: string | undefined,
  // Colours of other lines on this same track, which is drawn once in one colour. They must serve
  // both stops. Empty means strict.
  sharedTrackColours?: readonly string[]
): boolean {
  // An unknown colour is not a mismatch.
  if (!corridorColour || !lineColour) return true
  if (channelDistance(corridorColour, lineColour) <= CORRIDOR_COLOUR_TOLERANCE) return true
  if (sharedTrackColours) {
    for (const shared of sharedTrackColours) {
      if (channelDistance(corridorColour, shared) <= CORRIDOR_COLOUR_TOLERANCE) return true
    }
  }
  return false
}

/** How close a stop must be to vote for a stroke. 15 to 40 give the same result; 10 loses votes. */
export const CORRIDOR_INK_SAMPLE_DIST_WORLD = 15

/** Fewer votes than this is a coincidence. */
export const CORRIDOR_INK_MIN_VOTES = 3

/** The lead the winner needs. 1.2 to 1.5 give the same result; 2 refuses real ones. */
export const CORRIDOR_INK_MIN_LEAD = 1.5

/** Votes needed to overrule the brand colour. Also needs most of the line, or one stray stroke wins. */
export const CORRIDOR_INK_OVERRULE_MIN_VOTES = 6
export const CORRIDOR_INK_OVERRULE_MIN_SHARE = 0.6

/**
 * The colour a line is drawn in, voted by its stops. TJ:7, 7F and 14 differ from their brand. One
 * vote per stop and colour. Returns the brand when undecided.
 */
export function electArtworkColour(
  stops: ReadonlyArray<{ x: number, y: number }>,
  // Only corridors of the line's own mode. Takes a callback, to stay free of geometry.
  corridors: ReadonlyArray<{ c: string, project: (x: number, y: number) => number }>,
  brandColour: string | undefined,
  options?: {
    inkDistWorld?: number
    minVotes?: number
    minLead?: number
    overruleMinVotes?: number
    overruleMinShare?: number
  }
): string | undefined {
  if (stops.length === 0 || corridors.length === 0) return brandColour
  const inkDist = options?.inkDistWorld ?? CORRIDOR_INK_SAMPLE_DIST_WORLD
  const minVotes = options?.minVotes ?? CORRIDOR_INK_MIN_VOTES
  const minLead = options?.minLead ?? CORRIDOR_INK_MIN_LEAD
  const overruleVotes = options?.overruleMinVotes ?? CORRIDOR_INK_OVERRULE_MIN_VOTES
  const overruleShare = options?.overruleMinShare ?? CORRIDOR_INK_OVERRULE_MIN_SHARE

  const votes = new Map<string, number>()
  for (const stop of stops) {
    const inks = new Set<string>()
    for (const corridor of corridors) {
      if (corridor.c && corridor.project(stop.x, stop.y) <= inkDist) inks.add(corridor.c)
    }
    for (const ink of inks) votes.set(ink, (votes.get(ink) ?? 0) + 1)
  }

  // A tie never wins, since it can't pass the lead.
  let best: string | undefined
  let bestVotes = 0
  let runnerUp = 0
  for (const [ink, count] of votes) {
    if (count > bestVotes) {
      runnerUp = bestVotes
      best = ink
      bestVotes = count
    } else if (count > runnerUp) {
      runnerUp = count
    }
  }

  if (best === undefined || bestVotes < minVotes) return brandColour
  if (runnerUp > 0 && bestVotes < runnerUp * minLead) return brandColour
  // Overruling the brand needs more. See CORRIDOR_INK_OVERRULE_MIN_VOTES.
  if (brandColour && channelDistance(best, brandColour) > CORRIDOR_COLOUR_TOLERANCE) {
    if (bestVotes < overruleVotes) return brandColour
    if (bestVotes < stops.length * overruleShare) return brandColour
  }
  return best
}
