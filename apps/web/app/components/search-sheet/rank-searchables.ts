import type { Searchable } from '@commute/schemas'
import { filterBestTier, keywordScore, popularityTerm, SCORE_THRESHOLD } from 'utils/fuzzy-match'

/**
 * Temukan's ranking, shared with the desktop map's search bar so the same query
 * lists the same places in the same order on both. Returns [] under two
 * characters.
 */
export function rankSearchables(searchables: readonly Searchable[], rawQuery: string): Searchable[] {
  if (searchables.length === 0 || rawQuery.length < 2) return []
  const query = rawQuery.toLowerCase()

  /*
   * Score first, wrap later: only the (few) matches below the threshold get
   * an object — not the whole index on every keystroke.
   *
   * The searchable is held by reference rather than spread into the wrapper.
   * Spreading gave every match a fresh identity each keystroke, which meant
   * SearchableItem's memo() could never bail out and its `dataset` memo
   * (keyed on `searchable.data`) re-ran for every visible row. The identity
   * is stable across keystrokes, so now they both hold.
   */
  const scoredStations: {
    searchable: Searchable
    score: number
    matchScore: number
    sortNudge: number
  }[] = []
  for (const searchable of searchables) {
    let score = Infinity
    const keywords = searchable.keywords
    for (const keyword of keywords) {
      if (score === 0) break

      const keywordMatch = keywordScore(keyword, query)
      if (keywordMatch < score) score = keywordMatch
    }

    const finalScore = score + (1 - popularityTerm(searchable.score))
    if (finalScore >= SCORE_THRESHOLD) continue

    // Sub-unit ranking nudge applied only at sort time (NOT folded into
    // finalScore, so it can't push a borderline result past SCORE_THRESHOLD and
    // hide it). Always < 1, so it only reorders otherwise-close matches — never
    // lifts a poor match above a clearly better one. Prefer stations over
    // lines/hubs, and rail over TJ within stations.
    const isStation = searchable.type === 'STATION'
    const isTJ = isStation && searchable.operator === 'TJ'
    const sortNudge = (isStation ? 0 : 0.4) + (isTJ ? 0.2 : 0)

    scoredStations.push({
      searchable,
      score: finalScore,
      matchScore: score,
      sortNudge
    })
  }

  // Corrections are a fallback: exact matches hide typo matches, word-typo
  // matches hide window matches.
  return filterBestTier(scoredStations, station => station.matchScore)
    .sort((a, b) => (a.score + a.sortNudge) - (b.score + b.sortNudge) || a.searchable.title.localeCompare(b.searchable.title))
    .map(({ searchable }) => searchable)
}
