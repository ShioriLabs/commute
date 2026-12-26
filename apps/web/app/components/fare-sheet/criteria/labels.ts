import type { PaymentMethod } from '@commute/constants'
import type { FareCriteria, WalkingPreference } from 'utils/fare-criteria'

// Labels for the criteria. Use full Records, so a new payment method breaks the build.

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  STORED_VALUE: 'Kartu Uang Elektronik',
  JAKLINGKO: 'JakLingko',
  QRIS_TAP: 'QRIS Tap'
}

/** Short enough for a chip. Never shorten QRIS Tap to "QRIS", which is the QR code. */
export const PAYMENT_METHOD_SHORT_LABELS: Record<PaymentMethod, string> = {
  STORED_VALUE: 'KUE',
  JAKLINGKO: 'JakLingko',
  QRIS_TAP: 'QRIS Tap'
}

/** One word each, so the row never wraps. */
export const WALKING_SHORT_LABELS: Record<WalkingPreference, string> = {
  BRISK: 'Cepat',
  AVERAGE: 'Biasa',
  SLOW: 'Santai',
  SLOWEST: 'Pelan'
}

export const PAYMENT_METHOD_DESCRIPTIONS: Record<PaymentMethod, string> = {
  STORED_VALUE: 'Kartu bank kayak Flazz, e-Money, Brizzi, atau TapCash, atau KMT-nya Commuter Line',
  JAKLINGKO: 'Tarif integrasi antar MRT, LRT Jakarta, dan TransJakarta',
  QRIS_TAP: 'Bayar pakai QRIS Tap dari e-wallet kayak GoPay atau mobile banking kayak myBCA'
}

/**
 * Methods to offer. Leave JakLingko out until we know whether its discount comes off at the gate or
 * as cashback, since that decides which price to show.
 */
export const OFFERED_PAYMENT_METHODS: PaymentMethod[] = ['STORED_VALUE', 'QRIS_TAP']

/** One word, for the chip. */
export const MODES_LABELS: Record<FareCriteria['modes'], string> = {
  all: 'Semua',
  rail: 'Tanpa TransJakarta'
}

/** Name the cost: without TransJakarta, some pairs have no route. */
export const MODES_DESCRIPTIONS: Record<FareCriteria['modes'], string> = {
  all: 'Pakai semua pilihan yang ada, termasuk TransJakarta',
  rail: 'Cuma kereta dan MRT/LRT. Beberapa rute jadi nggak ketemu, soalnya TransJakarta yang nyambungin'
}

/** Plain speed words, after JR East's 歩く速度. */
export const WALKING_LABELS: Record<WalkingPreference, string> = {
  BRISK: 'Cepat',
  AVERAGE: 'Biasa',
  SLOW: 'Santai',
  SLOWEST: 'Pelan banget'
}

/** When to pick each speed. Never promise a duration; the result doesn't show one. */
export const WALKING_DESCRIPTIONS: Record<WalkingPreference, string> = {
  BRISK: 'Udah hafal jalur transitnya',
  AVERAGE: 'Bisa jalan tanpa bingung cari arah',
  SLOW: 'Belum yakin sama jalur transitnya',
  SLOWEST: 'Lagi bawa barang gede, atau jalan bareng anak atau orang tua'
}
