import { PAYMENT_METHODS } from '@commute/constants'
import { describe, expect, it } from 'vitest'
import { WALKING_PREFERENCES } from 'utils/fare-criteria'
import {
  MODES_DESCRIPTIONS,
  MODES_LABELS,
  OFFERED_PAYMENT_METHODS,
  PAYMENT_METHOD_DESCRIPTIONS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHOD_SHORT_LABELS,
  WALKING_DESCRIPTIONS,
  WALKING_LABELS,
  WALKING_SHORT_LABELS
} from './labels'

describe('criteria labels', () => {
  // Catches an empty string, which the type allows.
  it('labels and describes every payment method the constants define', () => {
    for (const method of Object.keys(PAYMENT_METHODS)) {
      expect(PAYMENT_METHOD_LABELS[method as keyof typeof PAYMENT_METHODS]).toBeTruthy()
      expect(PAYMENT_METHOD_DESCRIPTIONS[method as keyof typeof PAYMENT_METHODS]).toBeTruthy()
      expect(PAYMENT_METHOD_SHORT_LABELS[method as keyof typeof PAYMENT_METHODS]).toBeTruthy()
    }
  })

  // Keep it out until fare-summary.ts's cap is right.
  it('does not offer JakLingko while its cap is known-incorrect', () => {
    expect(OFFERED_PAYMENT_METHODS).not.toContain('JAKLINGKO')
    expect(OFFERED_PAYMENT_METHODS).toEqual(['STORED_VALUE', 'QRIS_TAP'])
  })

  it('only offers methods it can label', () => {
    for (const method of OFFERED_PAYMENT_METHODS) {
      expect(PAYMENT_METHOD_LABELS[method]).toBeTruthy()
    }
  })

  it('labels and describes both mode choices', () => {
    for (const mode of ['all', 'rail'] as const) {
      expect(MODES_LABELS[mode]).toBeTruthy()
      expect(MODES_DESCRIPTIONS[mode]).toBeTruthy()
    }
  })

  it('labels and describes every walking preference', () => {
    for (const preference of WALKING_PREFERENCES) {
      expect(WALKING_LABELS[preference]).toBeTruthy()
      expect(WALKING_DESCRIPTIONS[preference]).toBeTruthy()
      expect(WALKING_SHORT_LABELS[preference]).toBeTruthy()
    }
  })

  // They share a chip with two others.
  it('keeps the chip-segment labels short', () => {
    for (const preference of WALKING_PREFERENCES) {
      expect(WALKING_SHORT_LABELS[preference].length).toBeLessThanOrEqual(8)
    }
    for (const method of OFFERED_PAYMENT_METHODS) {
      expect(PAYMENT_METHOD_SHORT_LABELS[method].length).toBeLessThanOrEqual(10)
    }
  })

  // Never minutes; the app doesn't show walk times here.
  it('never promises a duration in walking copy', () => {
    for (const preference of WALKING_PREFERENCES) {
      expect(WALKING_DESCRIPTIONS[preference]).not.toMatch(/menit|jam\b|mnt/i)
      expect(WALKING_LABELS[preference]).not.toMatch(/menit|jam\b|mnt/i)
    }
  })
})
