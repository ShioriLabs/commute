import { describe, expect, it } from 'vitest'
import { buildTimetableSQL, convertDump, type KCIDump } from 'operators/kci/generateTimetableFromDumpSQL'
import { toTimetableRows } from 'operators/kci/sync'
import { fromFeedStationCode, toFeedStationCode } from 'operators/kci/formatters'

/** Shaped like /api/krl/schedules, trimmed. */
const departure = (trainId: string, dest = 'CIKARANG', time = '05:00:00') => ({
  train_id: trainId,
  ka_name: 'COMMUTER LINE CIKARANG',
  dest,
  time_est: time,
  dest_time: '06:00:00'
})
const ok = (...data: unknown[]) => ({ status: 200, data })

describe('toTimetableRows', () => {
  it('stores against our code, not the feed\'s', () => {
    const [row] = toTimetableRows('TTI', ok(departure('1001')))!
    expect(row!.id).toBe('KCI-TTI-1001')
    expect(row!.stationId).toBe('KCI-TTI')
    expect(row!.lineCode).toBe('C')
  })

  it('strips the literal "undefined " the feed sometimes prefixes', () => {
    const [row] = toTimetableRows('CUK', ok(departure('1001', 'undefined CIKARANG')))!
    expect(row!.boundFor).toBe('Cikarang')
  })

  it('drops the route from the destination, and stray spaces', () => {
    const boundFor = (dest: string) => toTimetableRows('CUK', ok(departure('1001', dest)))![0]!.boundFor
    expect(boundFor('BEKASI VIA MRI')).toBe('Bekasi')
    expect(boundFor('KAMPUNGBANDAN VIA PSE')).toBe('Kampung Bandan')
    expect(boundFor(' TANJUNGPRIUK')).toBe('Tanjung Priok')
  })

  it('refuses a body that is not a success', () => {
    expect(toTimetableRows('CUK', { status: 403, data: [] })).toBeNull()
    expect(toTimetableRows('CUK', '<!DOCTYPE html>')).toBeNull()
  })
})

describe('fromFeedStationCode', () => {
  it('undoes every rename toFeedStationCode applies', () => {
    expect(fromFeedStationCode(toFeedStationCode('TTI'))).toBe('TTI')
    expect(fromFeedStationCode(toFeedStationCode('GGL'))).toBe('GGL')
  })

  it('passes an unrenamed code through', () => {
    expect(fromFeedStationCode('CUK')).toBe('CUK')
  })
})

describe('convertDump', () => {
  const dump = (schedules: KCIDump['schedules']): KCIDump => ({ fetchedAt: '2026-10-06T01:20:00Z', schedules })

  it('keys a renamed station back to our code', () => {
    const { boards } = convertDump(dump({ THI: ok(departure('1001')) }))
    expect(boards[0]!.stationCode).toBe('TTI')
  })

  // Neither may wipe the existing board.
  it('reports failed and empty responses instead of converting them', () => {
    const { boards, failed, empty } = convertDump(dump({
      CUK: ok(departure('1001')),
      MRI: { status: 403, data: [] },
      JNG: ok()
    }))
    expect(boards.map(b => b.stationCode)).toEqual(['CUK'])
    expect(failed).toEqual(['MRI'])
    expect(empty).toEqual(['JNG'])
  })

  it('skips stations outside Jabodetabek, judged by the dump\'s own station list', () => {
    const { boards, outsideRegion } = convertDump({
      ...dump({ CUK: ok(departure('1001')), YK: ok(departure('2001')) }),
      stations: { data: [{ sta_id: 'CUK', group_wil: 0 }, { sta_id: 'YK', group_wil: 6 }] }
    })
    expect(boards.map(b => b.stationCode)).toEqual(['CUK'])
    expect(outsideRegion).toEqual(['YK'])
  })

  // The list can still use the old code.
  it('finds a renamed station\'s region under our code', () => {
    const { boards } = convertDump({
      ...dump({ GRG: ok(departure('1001')) }),
      stations: { data: [{ sta_id: 'GGL', group_wil: 0 }] }
    })
    expect(boards.map(b => b.stationCode)).toEqual(['GGL'])
  })

  describe('trips labelled with a line they do not run', () => {
    const rangkas = (trainId: string, dest: string) => ({ ...departure(trainId, dest), ka_name: 'COMMUTER LINE RANGKASBITUNG' })
    const lineOf = (boards: ReturnType<typeof convertDump>['boards'], trainId: string) =>
      boards.flatMap(board => board.rows).filter(row => row.tripNumber === trainId).map(row => row.lineCode)

    // 1727E on the 2026-10-06 dump.
    it('moves a trip onto the one line all its stops lie on', () => {
      const { boards, relabelled } = convertDump(dump({
        MRI: ok(rangkas('1727E', 'ANGKE')),
        THB: ok(rangkas('1727E', 'ANGKE')),
        DU: ok(rangkas('1727E', 'ANGKE'))
      }))
      expect(lineOf(boards, '1727E')).toEqual(['C', 'C', 'C'])
      expect(relabelled).toEqual([{ tripNumber: '1727E', from: 'R', to: 'C' }])
    })

    it('leaves a trip that runs its own line alone', () => {
      const { boards, relabelled } = convertDump(dump({
        THB: ok(rangkas('1614D', 'RANGKASBITUNG')),
        SRP: ok(rangkas('1614D', 'RANGKASBITUNG'))
      }))
      expect(lineOf(boards, '1614D')).toEqual(['R', 'R'])
      expect(relabelled).toEqual([])
    })

    // MRI and SUDB are on both lines, so nothing decides.
    it('keeps the feed\'s label when no single other line fits', () => {
      const tangerang = { ...departure('9001', 'DURI'), ka_name: 'COMMUTER LINE TANGERANG' }
      const { boards, relabelled } = convertDump(dump({ MRI: ok(tangerang), SUDB: ok(tangerang) }))
      expect(lineOf(boards, '9001')).toEqual(['T', 'T'])
      expect(relabelled).toEqual([])
    })
  })

  it('leaves out airport trains and empty stock runs', () => {
    const { boards } = convertDump(dump({
      MRI: ok(departure('1001'), { ...departure('801'), ka_name: 'COMMUTER LINE BASOETTA' }, { ...departure('R809-2'), ka_name: 'DINAS RANGKAIAN KRL' })
    }))
    expect(boards[0]!.rows.map(row => row.tripNumber)).toEqual(['1001'])
  })

  it('runs an extended feeder on weekdays and the short one at weekends', () => {
    const { boards } = convertDump(dump({
      SUD: ok(departure('6058A', 'CIKARANG VIA MRI', '17:59:00'), departure('1001')),
      MRI: ok(departure('6058A', 'CIKARANG VIA MRI', '18:05:00')),
      MTR: ok(departure('6058A', 'CIKARANG VIA MRI', '18:08:00'))
    }))
    const rows = boards.map(board => board.rows.map(r => [r.tripNumber, r.dayMask, r.boundFor]))
    expect(rows).toEqual([
      [['6058A', 4, 'Cikarang'], ['1001', 7, 'Cikarang'], ['5758', 3, 'Manggarai']],
      [['6058A', 4, 'Cikarang']],
      [['6058A', 4, 'Cikarang']]
    ])
  })

  it('puts back a JIS stop the feed dropped', () => {
    const priok = (id: string, time: string) => ({ ...departure(id, ' JAKARTAKOTA', time), ka_name: 'COMMUTER LINE TANJUNGPRIUK' })
    const { boards } = convertDump(dump({
      TPK: ok(priok('2203', '05:30:00'), priok('2205', '05:58:00')),
      JIS: ok(priok('2205', '06:03:00'))
    }))
    expect(boards[1]!.rows.map(row => [row.id, row.estimatedDeparture])).toEqual([['KCI-JIS-2205', '06:03:00'], ['KCI-JIS-2203', '05:35:00']])
  })

  it('dedupes on row id, last wins, as insertTimetable does', () => {
    const { boards } = convertDump(dump({ CUK: ok(departure('1001', 'CIKARANG', '05:00:00'), departure('1001', 'CIKARANG', '05:05:00')) }))
    expect(boards[0]!.rows).toHaveLength(1)
    expect(boards[0]!.rows[0]!.estimatedDeparture).toBe('05:05:00')
  })
})

describe('buildTimetableSQL', () => {
  const board = (count: number) => ({
    stationCode: 'MRI',
    rows: toTimetableRows('MRI', ok(...Array.from({ length: count }, (_, i) => departure(String(1000 + i)))))!
  })

  // generateBasoettaTimetableSQL owns line A here.
  it('spares line A when clearing the board', () => {
    expect(buildTimetableSQL([board(1)], 'now')).toContain(
      'DELETE FROM schedules WHERE stationId = \'KCI-MRI\' AND lineCode <> \'A\';'
    )
  })

  it('only inserts for a station we carry', () => {
    expect(buildTimetableSQL([board(1)], 'now')).toContain('WHERE EXISTS (SELECT 1 FROM stations WHERE id = \'KCI-MRI\')')
  })

  it('splits a busy board into 100-row statements', () => {
    expect(buildTimetableSQL([board(250)], 'now').match(/INSERT INTO schedules/g)).toHaveLength(3)
  })

  it('escapes quotes in feed text', () => {
    const rows = toTimetableRows('MRI', ok(departure('1001', 'JAKARTA KOTA\'S')))!
    expect(buildTimetableSQL([{ stationCode: 'MRI', rows }], 'now')).toContain('\'Jakarta Kota\'\'s\'')
  })
})
