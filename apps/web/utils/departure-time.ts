/**
 * Departure times in the API's 20-minute slots; anything finer gives the same answer. Arrival times
 * step by five, since any minute changes the train. Always in local time.
 */

import { DEPARTURE_SLOT_MINUTES } from '@commute/constants'

// For the picker and the saved cards.
export { DEPARTURE_SLOT_MINUTES }

/** What the chosen time means. */
export type TimeMode = 'depart' | 'arrive'

/** Minutes between times on offer. */
export const stepOf = (mode: TimeMode): number => mode === 'arrive' ? 5 : DEPARTURE_SLOT_MINUTES

/** Including today. */
const DAYS_OFFERED = 7

/** Round down, like the server, or a rider misses the train they meant. */
export function quantiseToSlot(date: Date, step: number = DEPARTURE_SLOT_MINUTES): Date {
  const slotted = new Date(date)
  slotted.setMinutes(Math.floor(date.getMinutes() / step) * step, 0, 0)
  return slotted
}

/** 0 to 23. */
export const DEPARTURE_HOURS = Array.from({ length: 24 }, (_, hour) => hour)

/** The minutes on offer. */
export const minutesFor = (mode: TimeMode): number[] =>
  Array.from({ length: 60 / stepOf(mode) }, (_, index) => index * stepOf(mode))

/** Where the arrival picker starts: the next half hour. */
export function nextHalfHour(now: Date = new Date()): Date {
  return new Date(quantiseToSlot(now, 30).getTime() + 30 * 60_000)
}

/** A day and a time, as a Date. */
export function composeDeparture(day: Date, hour: number, minute: number): Date {
  const at = new Date(day)
  at.setHours(hour, minute, 0, 0)
  return at
}

/** Move by whole slots. `'now'` counts as the current one. */
export function shiftBySlot(value: string, slots: number, now: Date = new Date(), step: number = DEPARTURE_SLOT_MINUTES): Date {
  const base = quantiseToSlot(value === 'now' ? now : new Date(value), step)
  return new Date(base.getTime() + slots * step * 60_000)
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

/** The chosen time with what it means: "Tiba besok 08.30". A departure needs no word. */
export function formatTimeLabel({ fareTime, timeMode }: { fareTime: string, timeMode: TimeMode }, now: Date = new Date()): string {
  const label = formatDepartureLabel(fareTime, now)
  return timeMode === 'arrive' && fareTime !== 'now' ? `Tiba ${label.replace('Besok', 'besok')}` : label
}

/** In ms, until its slot ends. At least a second, or the timer spins. Null for `'now'` and bad values. */
export function msUntilDepartureStale(value: string, now: Date = new Date(), step: number = DEPARTURE_SLOT_MINUTES): number | null {
  if (value === 'now') return null
  const at = new Date(value)
  if (Number.isNaN(at.getTime())) return null
  const slotMs = step * 60_000
  return Math.max(1_000, at.getTime() + slotMs - now.getTime())
}

/** Whether its slot has passed. The current slot stays valid. */
export function isStaleDeparture(value: string, now: Date = new Date(), step: number = DEPARTURE_SLOT_MINUTES): boolean {
  if (value === 'now') return false
  const at = new Date(value)
  if (Number.isNaN(at.getTime())) return true
  return at.getTime() < quantiseToSlot(now, step).getTime()
}
