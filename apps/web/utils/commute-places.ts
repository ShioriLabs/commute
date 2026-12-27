import { HOLIDAYS } from '@commute/constants'
import { useSyncExternalStore } from 'react'

// Where the rider lives and goes. Stays on the device: never put it in a URL, a request or a log.

const STORAGE_KEY = 'commute-places'

export const PLACE_LABELS = { KANTOR: 'Kantor', SEKOLAH: 'Sekolah', KAMPUS: 'Kampus' } as const
export type PlaceLabel = keyof typeof PLACE_LABELS

export interface CommutePlace {
  stationId: string
  /** From the door to the platform. */
  minutes: number
}

export interface CommutePlaces {
  home: CommutePlace | null
  other: CommutePlace | null
  label: PlaceLabel
  /** When to be at the other place, as a minute of the day. */
  startsAt: number
  /** When they can leave it. Before `startsAt` on a night shift. */
  endsAt: number
  /** The weekdays `startsAt` falls on, 0 for Sunday, in order. */
  days: number[]
  /** Go on public holidays too. */
  holidays: boolean
}

/** `OUT` is from home to the other place. */
export type CommuteDirection = 'OUT' | 'HOME'

const DEFAULT_MINUTES = 10
export const MAX_MINUTES = 90
const DAY = 24 * 60
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6]

export const NO_PLACES: CommutePlaces = { home: null, other: null, label: 'KANTOR', startsAt: 9 * 60, endsAt: 17 * 60, days: [1, 2, 3, 4, 5], holidays: false }

export function clampMinutes(minutes: number): number {
  return Number.isFinite(minutes) ? Math.min(MAX_MINUTES, Math.max(0, Math.round(minutes))) : DEFAULT_MINUTES
}

function parsePlace(raw: unknown): CommutePlace | null {
  if (typeof raw !== 'object' || raw === null) return null
  const { stationId, minutes } = raw as Partial<CommutePlace>
  if (typeof stationId !== 'string' || !stationId) return null
  return { stationId, minutes: clampMinutes(typeof minutes === 'number' ? minutes : Number.NaN) }
}

const isMinuteOfDay = (raw: unknown): raw is number => Number.isInteger(raw) && (raw as number) >= 0 && (raw as number) < DAY

/** Check each field alone, so one bad value never resets the others. */
export function parseCommutePlaces(raw: string | null): CommutePlaces {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw ?? 'null')
  } catch {
    return NO_PLACES
  }
  if (typeof parsed !== 'object' || parsed === null) return NO_PLACES
  const { home, other, label, startsAt, endsAt, days, holidays } = parsed as Record<string, unknown>
  return {
    home: parsePlace(home),
    other: parsePlace(other),
    label: typeof label === 'string' && Object.hasOwn(PLACE_LABELS, label) ? label as PlaceLabel : NO_PLACES.label,
    startsAt: isMinuteOfDay(startsAt) ? startsAt : NO_PLACES.startsAt,
    endsAt: isMinuteOfDay(endsAt) ? endsAt : NO_PLACES.endsAt,
    days: Array.isArray(days) ? ALL_DAYS.filter(day => days.includes(day)) : NO_PLACES.days,
    holidays: holidays === true
  }
}

/** The last parse, so readers get the same object until it changes. */
let cached: { raw: string | null, places: CommutePlaces } = { raw: null, places: NO_PLACES }
const listeners = new Set<() => void>()
const notify = () => listeners.forEach(listener => listener())

export function readCommutePlaces(): CommutePlaces {
  let raw: string | null
  try {
    raw = window.localStorage.getItem(STORAGE_KEY)
  } catch {
    return NO_PLACES
  }
  if (raw !== cached.raw) cached = { raw, places: parseCommutePlaces(raw) }
  return cached.places
}

export function writeCommutePlaces(places: CommutePlaces): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(places))
  } catch {
    // Storage is blocked.
  }
  notify()
}

export function clearCommutePlaces(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Storage is blocked.
  }
  notify()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  // Other tabs.
  window.addEventListener('storage', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

export function useCommutePlaces(): CommutePlaces {
  return useSyncExternalStore(subscribe, readCommutePlaces, () => NO_PLACES)
}

/** "09.00", for a minute of the day. */
export const formatMinuteOfDay = (minute: number): string =>
  `${String(Math.floor(minute / 60)).padStart(2, '0')}.${String(minute % 60).padStart(2, '0')}`

/** How long after `startsAt` a late rider still sees the way there. */
const LATE_GRACE = 60

/**
 * Which way the rider goes next, and the moment it is about: when to be there (`OUT`), or when they
 * can leave (`HOME`). By Jakarta time. Turns `OUT` again halfway through the time off, so night
 * shifts work too. Null when that shift starts on a day off.
 */
export function nextCommute(now: number, { startsAt, endsAt, days, holidays }: Pick<CommutePlaces, 'startsAt' | 'endsAt' | 'days' | 'holidays'>): { direction: CommuteDirection, at: number } | null {
  const minute = Math.floor(now / 60_000)
  const sinceStart = ((minute + 7 * 60) % DAY - startsAt + DAY) % DAY
  const shift = (endsAt - startsAt + DAY) % DAY || DAY
  const at = (minutesFromStart: number) => (minute - sinceStart + minutesFromStart) * 60_000
  const ahead = sinceStart >= shift + (DAY - shift) / 2
  const startAt = at(ahead ? DAY : 0)
  const startDate = new Date(startAt + 7 * 3_600_000)
  if (!days.includes(startDate.getUTCDay())) return null
  if (!holidays && HOLIDAYS.has(startDate.toISOString().slice(0, 10))) return null
  if (ahead || sinceStart < Math.min(LATE_GRACE, shift / 2)) return { direction: 'OUT', at: startAt }
  return { direction: 'HOME', at: at(shift) }
}

/** The trip, with the minutes at each end. Null until both places are set. */
export function commuteOf({ home, other }: CommutePlaces, direction: CommuteDirection): { from: string, to: string, minutes: number, minutesAfter: number } | null {
  if (!home || !other || home.stationId === other.stationId) return null
  const [start, end] = direction === 'OUT' ? [home, other] : [other, home]
  return { from: start.stationId, to: end.stationId, minutes: start.minutes, minutesAfter: end.minutes }
}
