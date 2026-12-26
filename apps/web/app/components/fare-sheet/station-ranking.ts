import type { PickableStation } from './pickable-station'
import { filterBestTier, isMidWord, keywordScore, popularityTerm, SCORE_THRESHOLD } from 'utils/fuzzy-match'

// Ranking for the fare pickers, shared by the dialog and the map's rail. Pure.

/** The best score over all keywords. Lowest wins. */
export function getStationScore(station: PickableStation, query: string) {
  let best = Number.POSITIVE_INFINITY
  for (const keyword of station.keywords) {
    const score = keywordScore(keyword, query)
    if (score === 0) return 0
    if (score < best) best = score
  }
  return best
}

/** For the quick-pick chips. */
export const RECENT_PICKS_KEY = 'fare-recent-stations'
export const RECENT_PICKS_MAX = 4

/** Remembered picks, or an empty list. Never throws. Both pickers use this. */
export function readRecentPicks(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(RECENT_PICKS_KEY) ?? '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.filter((id): id is string => typeof id === 'string')
  } catch {
    return []
  }
}

/**
 * Put `id` first, without duplicates, capped. Returns the new list. Ignore a failed write; it runs
 * inside setState.
 */
export function recordRecentPick(id: string, current: readonly string[]): string[] {
  const next = [id, ...current.filter(existing => existing !== id)].slice(0, RECENT_PICKS_MAX)
  try {
    localStorage.setItem(RECENT_PICKS_KEY, JSON.stringify(next))
  } catch {
    // See above.
  }
  return next
}

/** Several screens' worth, not the whole network. */
export const NO_QUERY_ROWS = 50

/** The most popular stations. A partial selection, since this runs while typing. */
export function topByPopularity(stations: PickableStation[], limit: number): PickableStation[] {
  if (limit <= 0) return []

  const isBetter = (a: PickableStation, b: PickableStation) =>
    (b.score ?? 0) - (a.score ?? 0) || a.name.localeCompare(b.name)

  const top: PickableStation[] = []
  for (const station of stations) {
    // Only the last one needs beating.
    if (top.length === limit && isBetter(top[top.length - 1], station) <= 0) continue
    let at = top.length
    while (at > 0 && isBetter(station, top[at - 1]) < 0) at--
    top.splice(at, 0, station)
    if (top.length > limit) top.pop()
  }
  return top
}

/** Ranked matches, or the popular ones under two characters. */
export function rankStations(stations: PickableStation[], rawQuery: string): PickableStation[] {
  if (rawQuery.length < 2) {
    // Capped; mounting every station is slow.
    return topByPopularity(stations, NO_QUERY_ROWS)
  }
  const query = rawQuery.toLowerCase()
  // Score first and keep only matches, to allocate less.
  const scored: { station: PickableStation, matchScore: number, finalScore: number, midWord: boolean }[] = []
  for (const station of stations) {
    const matchScore = getStationScore(station, query)
    const finalScore = matchScore + (1 - popularityTerm(station.score))
    if (finalScore >= SCORE_THRESHOLD) continue
    scored.push({ station, matchScore, finalScore, midWord: isMidWord(station.keywords, query, matchScore) })
  }
  // Typo matches only when nothing else matches.
  return filterBestTier(scored, ({ matchScore }) => matchScore)
    .sort((a, b) => Number(a.midWord) - Number(b.midWord) || a.finalScore - b.finalScore || a.station.name.localeCompare(b.station.name))
    .map(({ station }) => station)
}

/** Recent picks, padded with popular ones. */
export function quickPickStations(
  stations: PickableStation[],
  recentIds: readonly string[]
): PickableStation[] {
  const byId = new Map(stations.map(station => [station.id, station]))
  const picks: PickableStation[] = []
  for (const id of recentIds) {
    const station = byId.get(id)
    if (station && !picks.some(pick => pick.id === station.id)) picks.push(station)
    if (picks.length === RECENT_PICKS_MAX) return picks
  }
  // Enough to fill up even when every recent is skipped.
  const popular = topByPopularity(stations, RECENT_PICKS_MAX + picks.length)
  for (const station of popular) {
    if (picks.some(pick => pick.id === station.id)) continue
    picks.push(station)
    if (picks.length === RECENT_PICKS_MAX) break
  }
  return picks
}
