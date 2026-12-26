/** Delays for lists that enter one by one. Items are invisible until then, so always cap it. */

export interface StaggerOptions {
  /** In ms, between items. */
  step: number
  /** From here on, all the same. */
  maxIndex: number
  /** In ms, before the first. */
  offset?: number
}

/** For dense rows. */
export const LIST_STAGGER_MAX_INDEX = 12
export const LIST_STAGGER_STEP_MS = 30

/** For tall cards. */
export const CARD_STAGGER_MAX_INDEX = 6
export const CARD_STAGGER_STEP_MS = 45

/** Shared objects, since memoised rows read them. */
export const LIST_STAGGER: StaggerOptions = {
  step: LIST_STAGGER_STEP_MS,
  maxIndex: LIST_STAGGER_MAX_INDEX
}

export const CARD_STAGGER: StaggerOptions = {
  step: CARD_STAGGER_STEP_MS,
  maxIndex: CARD_STAGGER_MAX_INDEX
}

/** The rail starts while the first card is still moving. */
export const NAV_STAGGER_OFFSET_MS = 120
export const NAV_STAGGER_STEP_MS = 50

/** Faster than cards, so the name comes together quickly. */
export const WORDMARK_LETTER_STAGGER_MS = 35

/** Fast loads never show the wordmark. */
export const WORDMARK_REVEAL_DELAY_MS = 250

export const NAV_STAGGER: StaggerOptions = {
  step: NAV_STAGGER_STEP_MS,
  maxIndex: 4,
  offset: NAV_STAGGER_OFFSET_MS
}

/** For `animationDelay`. Whether to animate at all is up to the caller. */
export function staggerDelay(index: number, { step, maxIndex, offset = 0 }: StaggerOptions): string {
  const clamped = Math.min(Math.max(index, 0), maxIndex)
  return `${offset + clamped * step}ms`
}
