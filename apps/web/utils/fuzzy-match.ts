import { STATION_SCORE_MAX } from '@commute/constants'

// Match a query against the closest part of a keyword, so a typo like "dukuj" finds "dukuh atas bni".

/**
 * 0 is an exact part, 1-2 a typo in a word, 3-4 a typo inside a word. Popularity adds up to 1, so
 * it never beats a better match.
 */
export const SCORE_THRESHOLD = 5

/** From 0 to 1. Clamp it, or it could beat a better match. */
export function popularityTerm(score?: number): number {
  return Math.min(1, Math.max(0, (score ?? 0) / STATION_SCORE_MAX))
}

/** Short queries match exactly, or they match everything. */
function editBudget(queryLength: number): number {
  if (queryLength < 4) return 0
  if (queryLength < 6) return 1
  return 2
}

/** Clamped to maxDistance. */
function levenshteinDistance(a: string, b: string, maxDistance: number): number {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) >= maxDistance) return maxDistance

  const width = b.length + 1
  let prev: number[] = new Array(width)
  let curr: number[] = new Array(width)
  for (let j = 0; j < width; j++) prev[j] = j

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i
    let rowMin = i
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1]
        ? prev[j - 1] // match
        : 1 + Math.min(
          prev[j], // delete
          curr[j - 1], // insert
          prev[j - 1] // substitute
        )
      curr[j] = cost
      if (cost < rowMin) rowMin = cost
    }
    // It can only grow from here.
    if (rowMin >= maxDistance) return maxDistance
    const swap = prev
    prev = curr
    curr = swap
  }

  return Math.min(prev[b.length], maxDistance)
}

/** The smallest edit distance to any part of `haystack`, clamped to `maxDistance` (Sellers). */
export function substringEditDistance(haystack: string, needle: string, maxDistance: number): number {
  // Too short to match.
  if (needle.length - haystack.length >= maxDistance) return maxDistance

  const height = needle.length + 1
  let prev: number[] = new Array(height)
  let curr: number[] = new Array(height)
  // Delete everything so far.
  for (let i = 0; i < height; i++) prev[i] = i
  let best = prev[needle.length]

  for (let j = 1; j <= haystack.length; j++) {
    curr[0] = 0 // can start anywhere
    for (let i = 1; i <= needle.length; i++) {
      const cost = needle[i - 1] === haystack[j - 1]
        ? prev[i - 1] // match
        : 1 + Math.min(
          prev[i - 1], // substitute
          prev[i], // skip haystack char inside the window
          curr[i - 1] // skip needle char
        )
      curr[i] = cost
    }
    if (curr[needle.length] < best) best = curr[needle.length]
    const swap = prev
    prev = curr
    curr = swap
  }

  return Math.min(best, maxDistance)
}

/** See SCORE_THRESHOLD. Infinity without a match. `query` must be lowercase. */
export function keywordScore(keyword: string, query: string): number {
  if (keyword.includes(query)) return 0
  // One or two letters match exactly, never by typo.
  if (keyword.length < 3) return Infinity

  const budget = editBudget(query.length)
  if (budget === 0) return Infinity

  // A typo of the whole name, a word, or its start.
  let wordDistance = levenshteinDistance(keyword, query, budget + 1)
  if (wordDistance > budget && keyword.includes(' ')) {
    const words = keyword.split(' ')
    let prefixLength = 0
    for (let w = 0; w < words.length; w++) {
      const distance = levenshteinDistance(words[w], query, budget + 1)
      if (distance < wordDistance) wordDistance = distance
      prefixLength = w === 0 ? words[w].length : prefixLength + 1 + words[w].length
      if (w > 0 && prefixLength < keyword.length) {
        const prefixDistance = levenshteinDistance(keyword.slice(0, prefixLength), query, budget + 1)
        if (prefixDistance < wordDistance) wordDistance = prefixDistance
      }
      if (wordDistance === 1) break // it can't get better
    }
  }
  if (wordDistance <= budget) return wordDistance

  // Then anywhere inside.
  const windowDistance = substringEditDistance(keyword, query, budget + 1)
  return windowDistance <= budget ? windowDistance + 2 : Infinity
}

/** Whether `query` is in `keyword` from the start of a word. */
export function startsWord(keyword: string, query: string): boolean {
  for (let at = keyword.indexOf(query); at !== -1; at = keyword.indexOf(query, at + 1)) {
    if (at === 0 || !/[\p{L}\p{N}]/u.test(keyword[at - 1])) return true
  }
  return false
}

/** An exact match, but only inside a word, like "lipi" in "slipi". Sort these after the rest. */
export function isMidWord(keywords: readonly string[], query: string, score: number): boolean {
  return score === 0 && !keywords.some(keyword => startsWord(keyword, query))
}

/** 0 exact, 1 a word typo, 2 a typo inside. */
function matchTier(score: number): number {
  if (score === 0) return 0
  return score <= 2 ? 1 : 2
}

/** Keep only the best kind of match, or "karet" also shows "fatmawati indomaret". */
export function filterBestTier<T>(items: T[], scoreOf: (item: T) => number): T[] {
  let best = Infinity
  for (const item of items) {
    const tier = matchTier(scoreOf(item))
    if (tier < best) best = tier
    if (best === 0) break
  }
  if (best === Infinity) return items
  return items.filter(item => matchTier(scoreOf(item)) === best)
}
