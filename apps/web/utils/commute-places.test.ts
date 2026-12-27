import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextCommute, parseCommutePlaces, readCommutePlaces, writeCommutePlaces, clearCommutePlaces, commuteOf, clampMinutes, NO_PLACES, type CommutePlaces } from './commute-places'

const saved: CommutePlaces = {
  home: { stationId: 'KCI-DP', minutes: 15 },
  other: { stationId: 'KCI-SUD', minutes: 5 },
  label: 'KANTOR',
  startsAt: 8 * 60,
  endsAt: 16 * 60,
  days: [1, 2, 4],
  holidays: true
}

describe('parseCommutePlaces', () => {
  it('reads what was written', () => {
    expect(parseCommutePlaces(JSON.stringify(saved))).toEqual(saved)
  })

  it('reads anything unreadable as nothing set up', () => {
    for (const raw of [null, '', '{', 'null', '[]', '3', '"KCI-DP"']) expect(parseCommutePlaces(raw)).toEqual(NO_PLACES)
  })

  it('drops only the bad fields', () => {
    expect(parseCommutePlaces(JSON.stringify({ ...saved, other: { stationId: 7 }, label: 'GYM', startsAt: 5000, endsAt: '17', days: 'WD', holidays: 1 })))
      .toEqual({ ...NO_PLACES, home: saved.home })
  })

  it('keeps real days only, and none is allowed', () => {
    expect(parseCommutePlaces(JSON.stringify({ ...saved, days: [5, 1, 1, 9, 'x'] })).days).toEqual([1, 5])
    expect(parseCommutePlaces(JSON.stringify({ ...saved, days: [] })).days).toEqual([])
  })

  it('takes Monday to Friday for places saved before days existed', () => {
    const { days, holidays, ...old } = saved
    expect(days && holidays).toBe(true)
    expect(parseCommutePlaces(JSON.stringify(old))).toMatchObject({ days: [1, 2, 3, 4, 5], holidays: false })
  })

  it('keeps minutes whole and within range', () => {
    expect([-4, 0, 12.6, 400, Number.NaN].map(clampMinutes)).toEqual([0, 0, 13, 90, 10])
  })
})

describe('storage', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear()
    vi.stubGlobal('window', Object.assign(new EventTarget(), {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
        removeItem: (key: string) => void store.delete(key)
      }
    }))
  })
  afterEach(() => vi.unstubAllGlobals())

  it('writes, reads and clears', () => {
    writeCommutePlaces(saved)
    expect(readCommutePlaces()).toEqual(saved)
    clearCommutePlaces()
    expect(readCommutePlaces()).toEqual(NO_PLACES)
    expect(store.size).toBe(0)
  })

  // useSyncExternalStore loops on a new object per read.
  it('gives the same object until it changes', () => {
    writeCommutePlaces(saved)
    expect(readCommutePlaces()).toBe(readCommutePlaces())
  })
})

describe('nextCommute', () => {
  const at = (day: number, hhmm: string) => Date.parse(`2026-12-${day}T${hhmm}:00+07:00`)
  const weekdays = { days: [1, 2, 3, 4, 5], holidays: false }
  const day = { startsAt: 9 * 60, endsAt: 17 * 60, ...weekdays }
  const night = { startsAt: 18 * 60, endsAt: 6 * 60, ...weekdays }

  it('aims at the start in the morning, and an hour past it', () => {
    expect(nextCommute(at(28, '07:00'), day)).toEqual({ direction: 'OUT', at: at(28, '09:00') })
    expect(nextCommute(at(28, '09:59'), day)).toEqual({ direction: 'OUT', at: at(28, '09:00') })
  })

  it('aims at the end from then until halfway through the night', () => {
    expect(nextCommute(at(28, '10:00'), day)).toEqual({ direction: 'HOME', at: at(28, '17:00') })
    expect(nextCommute(at(28, '20:00'), day)).toEqual({ direction: 'HOME', at: at(28, '17:00') })
    expect(nextCommute(at(29, '00:59'), day)).toEqual({ direction: 'HOME', at: at(28, '17:00') })
    expect(nextCommute(at(29, '01:00'), day)).toEqual({ direction: 'OUT', at: at(29, '09:00') })
  })

  it('works for a night shift', () => {
    expect(nextCommute(at(28, '16:30'), night)).toEqual({ direction: 'OUT', at: at(28, '18:00') })
    expect(nextCommute(at(28, '23:00'), night)).toEqual({ direction: 'HOME', at: at(29, '06:00') })
    expect(nextCommute(at(29, '06:30'), night)).toEqual({ direction: 'HOME', at: at(29, '06:00') })
    expect(nextCommute(at(29, '12:00'), night)).toEqual({ direction: 'OUT', at: at(29, '18:00') })
  })

  // 25 December 2026 is a Friday and a holiday, 28 a Monday.
  it('is null on a day off, from halfway through the night before', () => {
    const wfhTuesday = { ...day, days: [1, 3, 4, 5] }
    expect(nextCommute(at(29, '00:59'), wfhTuesday)).toMatchObject({ direction: 'HOME' })
    expect(nextCommute(at(29, '01:00'), wfhTuesday)).toBeNull()
    expect(nextCommute(at(29, '17:30'), wfhTuesday)).toBeNull()
    expect(nextCommute(at(30, '01:00'), wfhTuesday)).toEqual({ direction: 'OUT', at: at(30, '09:00') })
    expect(nextCommute(at(28, '07:00'), { ...day, days: [] })).toBeNull()
  })

  it('goes by the day a night shift starts', () => {
    const thursday = { ...night, days: [4] }
    expect(nextCommute(at(25, '05:00'), thursday)).toEqual({ direction: 'HOME', at: at(25, '06:00') })
    expect(nextCommute(at(25, '16:00'), thursday)).toBeNull()
  })

  it('skips public holidays unless they go anyway', () => {
    expect(nextCommute(at(25, '07:00'), day)).toBeNull()
    expect(nextCommute(at(25, '07:00'), { ...day, holidays: true })).toEqual({ direction: 'OUT', at: at(25, '09:00') })
  })
})

describe('commuteOf', () => {
  it('takes the minutes at each end', () => {
    expect(commuteOf(saved, 'OUT')).toEqual({ from: 'KCI-DP', to: 'KCI-SUD', minutes: 15, minutesAfter: 5 })
    expect(commuteOf(saved, 'HOME')).toEqual({ from: 'KCI-SUD', to: 'KCI-DP', minutes: 5, minutesAfter: 15 })
  })

  it('needs two different stations', () => {
    expect(commuteOf({ ...saved, other: null }, 'OUT')).toBeNull()
    expect(commuteOf({ ...saved, other: saved.home }, 'OUT')).toBeNull()
  })
})
