import { describe, expect, it } from 'vitest'
import { compareTJLineCode, deprioritizeLines, sortLineKeysForDisplay, sortMixedLinesForDisplay } from './lines'

describe('compareTJLineCode', () => {
  it('orders corridors by number before letter suffix', () => {
    expect(['13E', '6', '6A'].sort(compareTJLineCode)).toEqual(['6', '6A', '13E'])
  })

  it('sorts an express variant inside its number group', () => {
    expect(['L13E', '13', '14'].sort(compareTJLineCode)).toEqual(['13', 'L13E', '14'])
  })

  it('sends non-numeric codes last', () => {
    expect(['PRJ2', '6'].sort(compareTJLineCode)).toEqual(['6', 'PRJ2'])
  })
})

describe('sortLineKeysForDisplay', () => {
  it('orders TJ keys by corridor number', () => {
    expect(sortLineKeysForDisplay(['TJ:13E', 'TJ:6A', 'TJ:6'], 'TJ')).toEqual(['TJ:6', 'TJ:6A', 'TJ:13E'])
  })

  it('drops seasonal PRJ shuttles', () => {
    expect(sortLineKeysForDisplay(['TJ:6', 'TJ:PRJ2'], 'TJ')).toEqual(['TJ:6'])
  })

  it('leaves other operators in their given order', () => {
    expect(sortLineKeysForDisplay(['KCI:C', 'KCI:B'], 'KCI')).toEqual(['KCI:C', 'KCI:B'])
  })
})

describe('deprioritizeLines', () => {
  const id = (key: string) => key

  it('puts the Cikarang line last at Jakarta Kota', () => {
    expect(deprioritizeLines(['KCI:C', 'KCI:B'], id, 'KCI', 'jakk')).toEqual(['KCI:B', 'KCI:C'])
  })

  it('leaves other stations alone', () => {
    expect(deprioritizeLines(['KCI:C', 'KCI:B'], id, 'KCI', 'MRI')).toEqual(['KCI:C', 'KCI:B'])
    expect(deprioritizeLines(['KCI:C', 'KCI:B'], id, 'KCI', undefined)).toEqual(['KCI:C', 'KCI:B'])
  })
})

describe('sortMixedLinesForDisplay', () => {
  const line = (operator: string, lineCode: string) => ({ operator, lineCode })

  it('orders TJ corridors by family, with L13E inside 13', () => {
    const codes = sortMixedLinesForDisplay(['13E', '4D', '6', 'L13E', '6A'].map(code => line('TJ', code))).map(l => l.lineCode)
    expect(codes).toEqual(['4D', '6', '6A', '13E', 'L13E'])
  })

  it('keeps other operators first and in their given order', () => {
    const sorted = sortMixedLinesForDisplay([line('KCI', 'C'), line('TJ', '6B'), line('MRTJ', 'M'), line('TJ', '1')])
    expect(sorted.map(l => `${l.operator}:${l.lineCode}`)).toEqual(['KCI:C', 'MRTJ:M', 'TJ:1', 'TJ:6B'])
  })

  it('drops the seasonal PRJ shuttles', () => {
    expect(sortMixedLinesForDisplay([line('TJ', 'PRJ2'), line('TJ', '2')]).map(l => l.lineCode)).toEqual(['2'])
  })
})
