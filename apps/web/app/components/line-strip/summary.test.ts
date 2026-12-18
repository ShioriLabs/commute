import { describe, expect, it } from 'vitest'
import type { LineDetail, LineDetailStation } from '@commute/schemas'
import { hasRailTransfer, lineSummary, lineTitle, stationTransfers } from './summary'

function st(code: string, extra: Partial<LineDetailStation> = {}): LineDetailStation {
  return { id: `KCI-${code}`, code, name: code, stationNumber: code, isInterchange: false, otherLines: [], transferLines: [], ...extra }
}

function detail(segments: LineDetail['segments']): LineDetail {
  return {
    operator: { code: 'KCI', name: 'Commuter Line' },
    line: { name: 'Lin X', lineCode: 'X', colorCode: '#ff0000' },
    segments
  } as LineDetail
}

describe('lineSummary', () => {
  it('runs trunk start to the continuation end, ignoring the ramp', () => {
    const d = detail([
      { kind: 'TRUNK', joinsAtCode: null, stations: [st('A'), st('B'), st('CIT')] },
      { kind: 'CONTINUATION', joinsAtCode: 'CIT', stations: [st('D'), st('BOO')] },
      { kind: 'RAMP', joinsAtCode: 'CIT', stations: [st('E'), st('NMO')] }
    ])
    expect(lineSummary(d)).toBe('A – BOO')
  })

  it('ends a loop line at the turnaround in the middle of the loop', () => {
    const d = detail([
      { kind: 'TRUNK', joinsAtCode: null, stations: [st('CKR'), st('JNG')] },
      { kind: 'LOOP', joinsAtCode: 'JNG', stations: [st('POK'), st('PSE'), st('KPB'), st('THB'), st('MRI'), st('MTR')] }
    ])
    expect(lineSummary(d)).toBe('CKR – KPB')
  })

  it('uses a TJ corridor\'s official name for its ends', () => {
    const d = detail([{ kind: 'TRUNK', joinsAtCode: null, stations: [st('A'), st('B')] }])
    d.operator = { code: 'TJ', name: 'TransJakarta' } as LineDetail['operator']
    d.line = { ...d.line, name: 'Ragunan - Galunggung' }
    expect(lineSummary(d)).toBe('Ragunan – Galunggung')
    expect(lineTitle('TJ', { name: 'Ragunan - Galunggung', lineCode: '6' })).toBe('Koridor 6')
    expect(lineTitle('KCI', { name: 'Lin Bogor', lineCode: 'B' })).toBe('Lin Bogor')
  })

  it('is null without a trunk', () => {
    expect(lineSummary(detail([]))).toBeNull()
  })
})

describe('stationTransfers', () => {
  it('puts same-operator lines first, other rail next, TJ apart', () => {
    const s = st('MRI', { otherLines: ['KCI:C'], transferLines: ['TJ:4', 'LRTJ:S'] })
    expect(stationTransfers(s)).toEqual({ rail: ['KCI:C', 'LRTJ:S'], tj: ['TJ:4'] })
    expect(hasRailTransfer(s)).toBe(true)
  })

  it('puts a TJ line\'s parallel corridors with TJ, not rail', () => {
    const s = { ...st('H1', { otherLines: ['TJ:6A', 'TJ:6B'], transferLines: ['MRTJ:M'] }), id: 'TJ-H1' }
    expect(stationTransfers(s)).toEqual({ rail: ['MRTJ:M'], tj: ['TJ:6A', 'TJ:6B'] })
    expect(hasRailTransfer({ ...s, transferLines: [] })).toBe(false)
  })

  it('does not promote a stop for TJ alone, and tolerates a missing field', () => {
    expect(hasRailTransfer(st('BLM', { transferLines: ['TJ:1'] }))).toBe(false)
    const legacy = { ...st('X') } as Partial<LineDetailStation>
    delete legacy.transferLines
    expect(stationTransfers(legacy as LineDetailStation)).toEqual({ rail: [], tj: [] })
  })
})
