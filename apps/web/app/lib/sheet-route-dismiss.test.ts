import { describe, expect, it } from 'vitest'
import { resolveDismiss } from './sheet-route-dismiss'

describe('resolveDismiss', () => {
  // In an embed, losing focus must not send the rider home.
  it('stays put when embedded, however much history there is', () => {
    expect(resolveDismiss({ historyLength: 1, embedded: true })).toBe('stay')
    expect(resolveDismiss({ historyLength: 12, embedded: true })).toBe('stay')
  })

  // /fare is a real page, so stay.
  it('stays put on a direct load with nothing behind it', () => {
    expect(resolveDismiss({ historyLength: 1, embedded: false })).toBe('stay')
  })

  // There is a page to go back to.
  it('goes back when opened from within the app', () => {
    expect(resolveDismiss({ historyLength: 2, embedded: false })).toBe('back')
    expect(resolveDismiss({ historyLength: 9, embedded: false })).toBe('back')
  })

  // 0 is not a history.
  it('treats a zero history length as nothing behind', () => {
    expect(resolveDismiss({ historyLength: 0, embedded: false })).toBe('stay')
  })
})
