/**
 * Departure times in the API's 20-minute slots; anything finer gives the same answer. Always in
 * local time.
 */

import { DEPARTURE_SLOT_MINUTES } from '@commute/constants'

// For the picker and the saved cards.
export { DEPARTURE_SLOT_MINUTES }

/** Including today. */
const DAYS_OFFERED = 7

/** Round down, like the server, or a rider misses the train they meant. */
export function quantiseToSlot(date: Date): Date {
  const slotted = new Date(date)
  slotted.setMinutes(Math.floor(date.getMinutes() / DEPARTURE_SLOT_MINUTES) * DEPARTURE_SLOT_MINUTES, 0, 0)
  return slotted
}

/** 0 to 23. */
export const DEPARTURE_HOURS = Array.from({ length: 24 }, (_, hour) => hour)

/** Slot starts only; other minutes give the same answer. */
export const DEPARTURE_MINUTES = Array.from(
  { length: 60 / DEPARTURE_SLOT_MINUTES },
  (_, index) => index * DEPARTURE_SLOT_MINUTES
)

/** A day and a time, as a Date. */
export function composeDeparture(day: Date, hour: number, minute: number): Date {
  const at = new Date(day)
  at.setHours(hour, minute, 0, 0)
  return at
}

/** Move by whole slots. `'now'` counts as the current one. */
export function shiftBySlot(value: string, slots: number, now: Date = new Date()): Date {
  const base = value === 'now' ? quantiseToSlot(now) : quantiseToSlot(new Date(value))
  return new Date(base.getTime() + slots * DEPARTURE_SLOT_MINUTES * 60_000)
}

/** Each at midnight. */
export function departureDays(from: Date = new Date()): Date[] {
  const days: Date[] = []
  const midnight = new Date(from)
  midnight.setHours(0, 0, 0, 0)
  for (let index = 0; index < DAYS_OFFERED; index += 1) {
    const day = new Date(midnight)
    day.setDate(midnight.getDate() + index)
    days.push(day)
  }
  return days
}

/** In local time. */
export function isSameLocalDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth()
    && a.getDate() === b.getDate()
}

/** "Hari ini", "Besok", else a date. Never "Lusa". */
export function formatDepartureDay(day: Date, now: Date = new Date()): string {
  const today = new Date(now)
  today.setHours(0, 0, 0, 0)
  const target = new Date(day)
  target.setHours(0, 0, 0, 0)
  const diffDays = Math.round((target.getTime() - today.getTime()) / 86_400_000)
  if (diffDays === 0) return 'Hari ini'
  if (diffDays === 1) return 'Besok'
  return target.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short' })
}

/** When the trip leaves. Name the day only when it isn't today. */
export function formatDepartureLabel(value: string, now: Date = new Date()): string {
  if (value === 'now') return 'Sekarang'
  const at = new Date(value)
  if (Number.isNaN(at.getTime())) return 'Sekarang'
  const clock = `${String(at.getHours()).padStart(2, '0')}.${String(at.getMinutes()).padStart(2, '0')}`
  return isSameLocalDay(at, now) ? clock : `${formatDepartureDay(at, now)} ${clock}`
}

/** In ms, until its slot ends. At least a second, or the timer spins. Null for `'now'` and bad values. */
export function msUntilDepartureStale(value: string, now: Date = new Date()): number | null {
  if (value === 'now') return null
  const at = new Date(value)
  if (Number.isNaN(at.getTime())) return null
  const slotMs = DEPARTURE_SLOT_MINUTES * 60_000
  return Math.max(1_000, at.getTime() + slotMs - now.getTime())
}

/** Whether its slot has passed. The current slot stays valid. */
export function isStaleDeparture(value: string, now: Date = new Date()): boolean {
  if (value === 'now') return false
  const at = new Date(value)
  if (Number.isNaN(at.getTime())) return true
  return at.getTime() < quantiseToSlot(now).getTime()
}
