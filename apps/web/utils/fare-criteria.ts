import { OPERATORS, PAYMENT_METHODS, type PaymentMethod } from '@commute/constants'
import type { OperatorCode } from '@commute/schemas'
import { isStaleDeparture, quantiseToSlot, stepOf, type TimeMode } from 'utils/departure-time'

// The fare settings, kept for the next visit. Never read them while rendering; see readFareCriteria.

export interface FareCriteria {
  paymentMethod: PaymentMethod
  /** `'now'`, or a chosen time in ISO, in steps of `stepOf(timeMode)`. A past one becomes `'now'`. */
  fareTime: 'now' | string
  /** Whether `fareTime` is when to leave or when to be there. Always `'depart'` with `'now'`. */
  timeMode: TimeMode
  /**
   * `'rail'` leaves out TransJakarta. Changes the route, so it goes to the server. Only
   * `/_internal/otw` reads it.
   */
  modes: 'all' | 'rail'
  /**
   * How fast the rider walks. Changes connections and ranking, never hides a route. Never word it
   * in minutes.
   */
  walking: WalkingPreference
  /** Limits the picker. `null` is every operator. */
  operator: OperatorCode | null
}

export const FARE_CRITERIA_KEY = 'fare-criteria'

/** Matches the API. Not imported, since the app doesn't use tsundere. */
export type WalkingPreference = 'BRISK' | 'AVERAGE' | 'SLOW' | 'SLOWEST'
export const WALKING_PREFERENCES: WalkingPreference[] = ['BRISK', 'AVERAGE', 'SLOW', 'SLOWEST']

/** `AVOID` is an old value and means SLOWEST. The API agrees. */
function parseWalking(raw: unknown): WalkingPreference | undefined {
  if (raw === 'AVOID') return 'SLOWEST'
  return WALKING_PREFERENCES.includes(raw as WalkingPreference) ? raw as WalkingPreference : undefined
}

export const DEFAULT_FARE_CRITERIA: FareCriteria = {
  paymentMethod: 'STORED_VALUE',
  fareTime: 'now',
  timeMode: 'depart',
  modes: 'all',
  // The API's default, so nothing is sent.
  walking: 'AVERAGE',
  operator: null
}

/** Leave now. A chosen time falls back to this. */
export const LEAVE_NOW: Pick<FareCriteria, 'fareTime' | 'timeMode'> = { fareTime: 'now', timeMode: 'depart' }

/** A bad or past time becomes `'now'`. */
function parseFareTime(raw: unknown, timeMode: TimeMode): Pick<FareCriteria, 'fareTime' | 'timeMode'> {
  if (raw === 'now') return LEAVE_NOW
  if (typeof raw !== 'string') return LEAVE_NOW
  const at = new Date(raw)
  if (Number.isNaN(at.getTime())) return LEAVE_NOW
  if (isStaleDeparture(raw, new Date(), stepOf(timeMode))) return LEAVE_NOW
  return { fareTime: quantiseToSlot(at, stepOf(timeMode)).toISOString(), timeMode }
}

/** Check each field alone, so one bad value never resets the others. */
export function parseFareCriteria(raw: string | null): FareCriteria {
  if (!raw) return DEFAULT_FARE_CRITERIA

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return DEFAULT_FARE_CRITERIA
  }
  // Null, arrays and plain values too.
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return DEFAULT_FARE_CRITERIA
  }

  const record = parsed as Record<string, unknown>
  const paymentMethod = typeof record.paymentMethod === 'string' && record.paymentMethod in PAYMENT_METHODS
    ? record.paymentMethod as PaymentMethod
    : DEFAULT_FARE_CRITERIA.paymentMethod
  const time = parseFareTime(record.fareTime, record.timeMode === 'arrive' ? 'arrive' : 'depart')
  // Not checked, since an operator can come back.
  const modes = record.modes === 'rail' ? 'rail' : DEFAULT_FARE_CRITERIA.modes
  const walking = parseWalking(record.walking) ?? DEFAULT_FARE_CRITERIA.walking
  const operator = typeof record.operator === 'string'
    ? record.operator as OperatorCode
    : null

  return { paymentMethod, ...time, modes, walking, operator }
}

/** Call after mount, never in `useState`. */
export function readFareCriteria(): FareCriteria {
  try {
    return parseFareCriteria(localStorage.getItem(FARE_CRITERIA_KEY))
  } catch {
    // Storage can throw; use the defaults.
    return DEFAULT_FARE_CRITERIA
  }
}

export function writeFareCriteria(criteria: FareCriteria) {
  try {
    localStorage.setItem(FARE_CRITERIA_KEY, JSON.stringify(criteria))
  } catch {
    // See readFareCriteria.
  }
}

/**
 * Drop an operator that came from the URL, so a link never changes the rider's own filter. One they
 * chose is kept.
 */
export function criteriaToPersist(
  criteria: FareCriteria,
  fromUrl: Partial<FareCriteria> | undefined
): FareCriteria {
  const inherited = fromUrl?.operator
  if (inherited && criteria.operator === inherited) {
    return { ...criteria, operator: DEFAULT_FARE_CRITERIA.operator }
  }
  return criteria
}

/**
 * Leave out defaults, so keys and links stay the same. Never include `operator`, which only limits
 * the picker.
 */
export function fareQueryParams(criteria: FareCriteria): URLSearchParams {
  const params = new URLSearchParams()
  if (criteria.paymentMethod !== DEFAULT_FARE_CRITERIA.paymentMethod) {
    params.set('paymentMethod', criteria.paymentMethod)
  }
  // `'now'` sends nothing, so the default key stays the same.
  if (criteria.fareTime !== 'now') params.set(criteria.timeMode === 'arrive' ? 'arriveBy' : 'at', criteria.fareTime)
  // Changes the route, unlike `operator`.
  if (criteria.modes !== DEFAULT_FARE_CRITERIA.modes) params.set('modes', criteria.modes)
  // Changes the order.
  if (criteria.walking !== DEFAULT_FARE_CRITERIA.walking) params.set('walking', criteria.walking)
  return params
}

/**
 * What a /fare link sets, for this visit only. Undefined when it sets nothing. An unknown operator
 * is dropped, or the picker is empty.
 */
export function readCriteriaFromUrl(params: URLSearchParams): Partial<FareCriteria> | undefined {
  const criteria: Partial<FareCriteria> = {}

  const paymentMethod = params.get('paymentMethod')
  if (paymentMethod && paymentMethod in PAYMENT_METHODS) {
    criteria.paymentMethod = paymentMethod as PaymentMethod
  }

  // Keep it, or a shared rail route becomes another one.
  if (params.get('modes') === 'rail') criteria.modes = 'rail'

  // Keep it, or the shared trip changes. A past one becomes `'now'`.
  const arriveBy = params.get('arriveBy')
  const at = arriveBy ?? params.get('at')
  if (at) {
    const time = parseFareTime(at, arriveBy ? 'arrive' : 'depart')
    if (time.fareTime !== 'now') Object.assign(criteria, time)
  }

  // Keep the sender's order.
  const walking = parseWalking(params.get('walking'))
  if (walking) criteria.walking = walking

  // `NUL` is internal and has no stations.
  const operator = params.get('operator')
  if (operator && operator !== 'NUL' && operator in OPERATORS) {
    criteria.operator = operator as OperatorCode
  }

  return Object.keys(criteria).length > 0 ? criteria : undefined
}
