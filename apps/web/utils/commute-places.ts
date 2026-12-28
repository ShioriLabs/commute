import { HOLIDAYS } from '@commute/constants'
import { useSyncExternalStore } from 'react'
import { entryKey, type SavedEntry } from './saved-stations'

// Where the rider lives and goes. Stays on the device: never put it in a URL, a request or a log.

const STORAGE_KEY = 'commute-places'

export interface CommutePlace {
  stationId: string
  /** From the door to the platform. */
  minutes: number
}

/** What the way home changes. Null follows the way there. */
export interface CommuteBack {
  from: string | null
  to: string | null
  /** From the other place to `from`. */
  minutes: number | null
}

export interface CommutePlaces {
  home: CommutePlace | null
  other: CommutePlace | null
  back: CommuteBack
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
export const DIRECTION_LABELS: Record<CommuteDirection, string> = { OUT: 'Berangkat', HOME: 'Pulang' }

const DEFAULT_MINUTES = 10
export const MAX_MINUTES = 90
const DAY = 24 * 60
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6]

export const NO_PLACES: CommutePlaces = { home: null, other: null, back: { from: null, to: null, minutes: null }, startsAt: 9 * 60, endsAt: 17 * 60, days: [1, 2, 3, 4, 5], holidays: false }

export function clampMinutes(minutes: number): number {
  return Number.isFinite(minutes) ? Math.min(MAX_MINUTES, Math.max(0, Math.round(minutes))) : DEFAULT_MINUTES
}

function parsePlace(raw: unknown): CommutePlace | null {
  if (typeof raw !== 'object' || raw === null) return null
  const { stationId, minutes } = raw as Partial<CommutePlace>
  if (typeof stationId !== 'string' || !stationId) return null
  return { stationId, minutes: clampMinutes(typeof minutes === 'number' ? minutes : Number.NaN) }
}

function parseBack(raw: unknown): CommuteBack {
  if (typeof raw !== 'object' || raw === null) return NO_PLACES.back
  const { from, to, minutes } = raw as Partial<CommuteBack>
  return {
    from: typeof from === 'string' && from ? from : null,
    to: typeof to === 'string' && to ? to : null,
    minutes: typeof minutes === 'number' ? clampMinutes(minutes) : null
  }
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
  const { home, other, back, startsAt, endsAt, days, holidays } = parsed as Record<string, unknown>
  return {
    home: parsePlace(home),
    other: parsePlace(other),
    back: parseBack(back),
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

/** The way home, with what it takes from the way there. */
export function backOf({ home, other, back }: Pick<CommutePlaces, 'home' | 'other' | 'back'>): CommuteBack {
  return {
    from: back.from ?? other?.stationId ?? null,
    to: back.to ?? home?.stationId ?? null,
    minutes: back.minutes ?? other?.minutes ?? null
  }
}

/** Change the way home. A value the way there already has follows it again. */
export function withBack(places: CommutePlaces, change: Partial<CommuteBack>): CommutePlaces {
  const there = backOf({ ...places, back: NO_PLACES.back })
  const { from, to, minutes } = { ...places.back, ...change }
  return {
    ...places,
    back: {
      from: from === there.from ? null : from,
      to: to === there.to ? null : to,
      minutes: minutes === there.minutes ? null : minutes
    }
  }
}

/** Set both stations of one direction. The minutes stay. */
export function withRoute(places: CommutePlaces, direction: CommuteDirection, from: string, to: string): CommutePlaces {
  if (direction === 'HOME') return withBack(places, { from, to })
  return {
    ...places,
    home: { stationId: from, minutes: places.home?.minutes ?? DEFAULT_MINUTES },
    other: { stationId: to, minutes: places.other?.minutes ?? DEFAULT_MINUTES }
  }
}

/** One direction as set so far. `minutes` is to `from`. */
export function commuteEndsOf(places: CommutePlaces, direction: CommuteDirection): { from: string | null, to: string | null, minutes: number } {
  const { from, to, minutes } = direction === 'HOME'
    ? backOf(places)
    : { from: places.home?.stationId ?? null, to: places.other?.stationId ?? null, minutes: places.home?.minutes }
  return { from, to, minutes: minutes ?? DEFAULT_MINUTES }
}

/** The trip, with the minutes at each end; none at home, where nothing needs them. Null until it has two different stations. */
export function commuteOf(places: CommutePlaces, direction: CommuteDirection): { from: string, to: string, minutes: number, minutesAfter: number } | null {
  const { from, to, minutes } = commuteEndsOf(places, direction)
  if (!from || !to || from === to) return null
  return { from, to, minutes, minutesAfter: direction === 'OUT' ? places.other?.minutes ?? 0 : 0 }
}

/** The saved list without the commute's own two routes. */
export function withoutCommute(entries: readonly SavedEntry[], places: CommutePlaces): SavedEntry[] {
  const own = (['OUT', 'HOME'] as const).map((direction) => {
    const commute = commuteOf(places, direction)
    return commute && entryKey({ type: 'ROUTE', from: commute.from, to: commute.to })
  })
  return entries.filter(entry => !own.includes(entryKey(entry)))
}
