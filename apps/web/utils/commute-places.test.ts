import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { backCommuteOnce, backOf, commuteUseOf, isCommuteSaved, nextCommute, saveCommute, syncCommuteRoutes, parseCommutePlaces, readCommutePlaces, writeCommutePlaces, clearCommutePlaces, commuteOf, clampMinutes, NO_PLACES, withBack, withoutCommute, withRoute, type CommutePlaces } from './commute-places'
import { readSavedEntries, writeSavedEntries, type SavedEntry } from './saved-stations'

const saved: CommutePlaces = {
  home: { stationId: 'KCI-DP', minutes: 15 },
  other: { stationId: 'KCI-SUD', minutes: 5 },
  back: { from: null, to: null, minutes: null },
  startsAt: 8 * 60,
  endsAt: 16 * 60,
  days: [1, 2, 4],
  holidays: true,
  added: []
}
const kranji: CommutePlaces = { ...saved, back: { from: null, to: 'KCI-KRI', minutes: null } }
const route = (from: string, to: string) => ({ type: 'ROUTE' as const, from, to })
const there = route('KCI-DP', 'KCI-SUD')
const home = route('KCI-SUD', 'KCI-DP')
const toKranji = route('KCI-SUD', 'KCI-KRI')

describe('parseCommutePlaces', () => {
  it('reads what was written', () => {
    expect(parseCommutePlaces(JSON.stringify(saved))).toEqual(saved)
  })

  it('reads anything unreadable as nothing set up', () => {
    for (const raw of [null, '', '{', 'null', '[]', '3', '"KCI-DP"']) expect(parseCommutePlaces(raw)).toEqual(NO_PLACES)
  })

  it('drops only the bad fields', () => {
    expect(parseCommutePlaces(JSON.stringify({ ...saved, other: { stationId: 7 }, startsAt: 5000, endsAt: '17', days: 'WD', holidays: 1, added: 'x' })))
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
    const localStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key)
    }
    vi.stubGlobal('localStorage', localStorage)
    vi.stubGlobal('window', Object.assign(new EventTarget(), { localStorage }))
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

  it('saves its pairs, and clearing removes only those', () => {
    writeSavedEntries(['KCI-MRI', there])
    saveCommute(kranji)
    expect(readSavedEntries()).toEqual(['KCI-MRI', there, toKranji])
    expect(readCommutePlaces().added).toEqual(['ROUTE:KCI-SUD>KCI-KRI'])
    clearCommutePlaces()
    expect(readSavedEntries()).toEqual(['KCI-MRI', there])
  })

  it('upgrades both older formats once', () => {
    const { added, back, ...old } = saved
    expect(added && back).toBeTruthy()
    for (const places of [{ ...old, label: 'KANTOR' }, { ...old, back }]) {
      store.clear()
      store.set('commute-places', JSON.stringify(places))
      writeSavedEntries(['KCI-MRI'])
      backCommuteOnce()
      expect(readSavedEntries()).toEqual(['KCI-MRI', there, home])
      // Deleted later: stays deleted.
      writeSavedEntries(['KCI-MRI'])
      backCommuteOnce()
      expect(readSavedEntries()).toEqual(['KCI-MRI'])
    }
  })

  it('leaves a device without a commute alone', () => {
    writeCommutePlaces({ ...NO_PLACES, days: [1] })
    const before = [...store]
    backCommuteOnce()
    expect([...store]).toEqual(before)
  })

  it('survives a corrupt list', () => {
    store.set('saved-stations', '{not json')
    saveCommute(saved)
    expect(readSavedEntries()).toEqual([there, home])
  })
})

describe('syncCommuteRoutes', () => {
  const others: SavedEntry[] = ['KCI-MRI', route('KCI-BOO', 'KCI-DP'), 'MRTJ-DKA']
  const thamrin = { stationId: 'KCI-THB', minutes: 5 }

  it('adds what is missing to the end, once', () => {
    const first = syncCommuteRoutes(others, NO_PLACES, saved)
    expect(first).toEqual({ entries: [...others, there, home], added: ['ROUTE:KCI-DP>KCI-SUD', 'ROUTE:KCI-SUD>KCI-DP'] })
    expect(syncCommuteRoutes(first.entries, { ...saved, added: first.added }, saved)).toEqual(first)
  })

  it('leaves saved pairs where they are', () => {
    const entries = [home, ...others, there]
    expect(syncCommuteRoutes(entries, NO_PLACES, saved)).toEqual({ entries, added: [] })
  })

  it('keeps the old way there, and swaps a way home that followed it', () => {
    const { entries, added } = syncCommuteRoutes([...others], NO_PLACES, saved)
    expect(syncCommuteRoutes([...entries, 'KCI-CKI'], { ...saved, added }, { ...saved, other: thamrin }).entries)
      .toEqual([...others, there, route('KCI-THB', 'KCI-DP'), 'KCI-CKI', route('KCI-DP', 'KCI-THB')])
    expect(syncCommuteRoutes(entries, { ...saved, added }, kranji).entries).toEqual([...others, there, toKranji])
  })

  it('never removes a pair the rider saved', () => {
    expect(syncCommuteRoutes([there, home], saved, { ...saved, other: thamrin }).entries)
      .toEqual([there, home, route('KCI-DP', 'KCI-THB'), route('KCI-THB', 'KCI-DP')])
  })

  it('keeps the old way home when the rider chose its stations', () => {
    const { entries, added } = syncCommuteRoutes([], NO_PLACES, kranji)
    expect(syncCommuteRoutes(entries, { ...kranji, added }, { ...kranji, other: thamrin }).entries).toContainEqual(toKranji)
  })

  it('adds nothing without two different stations', () => {
    expect(syncCommuteRoutes(others, NO_PLACES, { ...saved, other: null }).entries).toEqual(others)
    expect(syncCommuteRoutes(others, NO_PLACES, { ...saved, other: saved.home }).entries).toEqual(others)
  })
})

describe('isCommuteSaved', () => {
  it('needs both pairs in the list', () => {
    expect(isCommuteSaved(kranji, ['KCI-MRI', toKranji, there])).toBe(true)
    expect(isCommuteSaved(kranji, [there, home])).toBe(false)
    expect(isCommuteSaved(NO_PLACES, [there, home])).toBe(false)
  })

  it('says which direction uses a pair', () => {
    expect(commuteUseOf(kranji, 'KCI-DP', 'KCI-SUD')).toBe('OUT')
    expect(commuteUseOf(kranji, 'KCI-SUD', 'KCI-KRI')).toBe('HOME')
    expect(commuteUseOf(kranji, 'KCI-SUD', 'KCI-DP')).toBeNull()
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
    expect(commuteOf(saved, 'HOME')).toEqual({ from: 'KCI-SUD', to: 'KCI-DP', minutes: 5, minutesAfter: 0 })
  })

  it('needs two different stations', () => {
    expect(commuteOf({ ...saved, other: null }, 'OUT')).toBeNull()
    expect(commuteOf({ ...saved, other: saved.home }, 'OUT')).toBeNull()
  })
})

describe('Pulang', () => {
  it('is Berangkat reversed for places saved before it existed', () => {
    const { back, ...old } = saved
    expect(parseCommutePlaces(JSON.stringify(old)).back).toEqual(back)
    expect(backOf(saved)).toEqual({ from: 'KCI-SUD', to: 'KCI-DP', minutes: 5 })
  })

  it('can end somewhere else', () => {
    expect(commuteOf(kranji, 'OUT')).toEqual({ from: 'KCI-DP', to: 'KCI-SUD', minutes: 15, minutesAfter: 5 })
    expect(commuteOf(kranji, 'HOME')).toEqual({ from: 'KCI-SUD', to: 'KCI-KRI', minutes: 5, minutesAfter: 0 })
  })

  it('follows Berangkat in what it does not change', () => {
    expect(commuteOf({ ...kranji, other: { stationId: 'KCI-THB', minutes: 8 } }, 'HOME')).toEqual({ from: 'KCI-THB', to: 'KCI-KRI', minutes: 8, minutesAfter: 0 })
  })

  it('follows again when set back to the same value', () => {
    expect(withBack(kranji, { to: 'KCI-DP' }).back).toEqual(saved.back)
    expect(withBack(saved, { minutes: 5 }).back.minutes).toBeNull()
    expect(withBack(saved, { minutes: 0 }).back.minutes).toBe(0)
  })

  it('has no trip between one station and itself', () => {
    expect(commuteOf(withBack(saved, { to: 'KCI-SUD' }), 'HOME')).toBeNull()
  })

  it('drops only the bad fields', () => {
    expect(parseCommutePlaces(JSON.stringify({ ...saved, back: { from: 7, to: 'KCI-KRI', minutes: 'x' } })).back).toEqual(kranji.back)
    expect(parseCommutePlaces(JSON.stringify({ ...saved, back: 'x' })).back).toEqual(NO_PLACES.back)
  })
})

describe('withRoute', () => {
  it('fills the stations and keeps the minutes', () => {
    expect(withRoute(kranji, 'OUT', 'KCI-CUK', 'KCI-THB'))
      .toEqual({ ...kranji, home: { stationId: 'KCI-CUK', minutes: 15 }, other: { stationId: 'KCI-THB', minutes: 5 } })
    expect(withRoute(saved, 'HOME', 'KCI-SUD', 'KCI-KRI')).toEqual(kranji)
  })

  it('starts at 10 minutes when nothing was set', () => {
    expect(withRoute(NO_PLACES, 'OUT', 'KCI-CUK', 'KCI-SUD').home).toEqual({ stationId: 'KCI-CUK', minutes: 10 })
  })
})

describe('withoutCommute', () => {
  it('drops only the two routes of the commute', () => {
    const others = ['KCI-DP', route('KCI-DP', 'KCI-KRI'), route('KCI-SUD', 'KCI-DP'), route('KCI-KRI', 'KCI-SUD')]
    expect(withoutCommute([route('KCI-DP', 'KCI-SUD'), ...others, route('KCI-SUD', 'KCI-KRI')], kranji)).toEqual(others)
  })
})
