import type { Searchable } from '@commute/schemas'
import { filterBestTier, isMidWord, keywordScore, popularityTerm, SCORE_THRESHOLD } from 'utils/fuzzy-match'

/** Temukan's ranking, shared with the map's search bar. Empty under two characters. */
export function rankSearchables(searchables: readonly Searchable[], rawQuery: string): Searchable[] {
  if (searchables.length === 0 || rawQuery.length < 2) return []
  const query = rawQuery.toLowerCase()

  // Wrap only the matches, and never spread the searchable; its identity keeps rows memoized.
  const scoredStations: {
    searchable: Searchable
    score: number
    matchScore: number
    midWord: boolean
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

    // Sorting only, and always below 1. Stations first, rail before TJ.
    const isStation = searchable.type === 'STATION'
    const isTJ = isStation && searchable.operator === 'TJ'
    const sortNudge = (isStation ? 0 : 0.4) + (isTJ ? 0.2 : 0)

    scoredStations.push({
      searchable,
      score: finalScore,
      matchScore: score,
      midWord: isMidWord(keywords, query, score),
      sortNudge
    })
  }

  // Typo matches only when nothing matches exactly.
  return filterBestTier(scoredStations, station => station.matchScore)
    .sort((a, b) => Number(a.midWord) - Number(b.midWord) || (a.score + a.sortNudge) - (b.score + b.sortNudge) || a.searchable.title.localeCompare(b.searchable.title))
    .map(({ searchable }) => searchable)
}
