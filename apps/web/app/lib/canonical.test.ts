import { describe, expect, it } from 'vitest'
import { canonicalPath } from './canonical'

describe('canonicalPath', () => {
  it('folds one-ended fare links into the fare page', () => {
    expect(canonicalPath('/fare', '')).toBe('/fare')
    expect(canonicalPath('/fare', '?to=KCI-RW')).toBe('/fare')
    expect(canonicalPath('/fare', '?from=KCI-RW')).toBe('/fare')
  })

  it('keeps a pair, without the settings and route beside it', () => {
    expect(canonicalPath('/fare', '?j=C.SUD-MRI&to=KCI-MRI&paymentMethod=QRIS&from=KCI-SUD'))
      .toBe('/fare?from=KCI-SUD&to=KCI-MRI')
  })

  it('drops the query everywhere else', () => {
    expect(canonicalPath('/hubs/dukuh-atas', '?m=MRTJ-DKA')).toBe('/hubs/dukuh-atas')
    expect(canonicalPath('/map', '?from=KCI-SUD&to=KCI-MRI')).toBe('/map')
  })

  it('keeps a timetable apart from its station', () => {
    expect(canonicalPath('/stations/KCI/DAR/timetable', '')).toBe('/stations/KCI/DAR/timetable')
  })

  it('drops a trailing slash, except the home page\'s own', () => {
    expect(canonicalPath('/stations/KCI/DAR/', '')).toBe('/stations/KCI/DAR')
    expect(canonicalPath('/', '?utm_source=x')).toBe('/')
  })
})
