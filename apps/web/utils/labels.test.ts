import { describe, expect, it } from 'vitest'
import { STATION_SPONSORS } from '@commute/constants'
import { formatPlatformCode, joinLabels, splitSponsor } from './labels'

describe('joinLabels', () => {
  it('joins station names with a spaced middot', () => {
    expect(joinLabels(['Manggarai', 'BNI City', 'Kampung Bandan'])).toBe('Manggarai · BNI City · Kampung Bandan')
  })

  it('leaves a single label untouched', () => {
    expect(joinLabels(['Jakarta Kota'])).toBe('Jakarta Kota')
  })

  it('returns an empty string for no labels', () => {
    expect(joinLabels([])).toBe('')
  })
})

describe('formatPlatformCode', () => {
  // Stations sign an island platform as a range ("1/2"), so the separator is
  // tightened rather than spaced like a label join.
  it('replaces the slash in a platform range', () => {
    expect(formatPlatformCode('1/2')).toBe('1·2')
    expect(formatPlatformCode('3/4')).toBe('3·4')
  })

  it('leaves a single platform untouched', () => {
    expect(formatPlatformCode('1')).toBe('1')
  })

  it('tolerates padded slashes', () => {
    expect(formatPlatformCode('5 / 6')).toBe('5·6')
  })

  it('handles non-numeric platform identifiers', () => {
    expect(formatPlatformCode('2A/2B')).toBe('2A·2B')
  })
})

describe('splitSponsor', () => {
  it('splits a listed sponsored name', () => {
    expect(splitSponsor('Dukuh Atas Bank Syariah Indonesia')).toEqual({ name: 'Dukuh Atas', sponsor: 'Bank Syariah Indonesia' })
    expect(splitSponsor('Pancoran bank bjb', 0)).toEqual({ name: 'Pancoran', sponsor: 'bank bjb' })
    expect(splitSponsor('Kuningan Visa', 0)).toEqual({ name: 'Kuningan', sponsor: 'Visa' })
    expect(splitSponsor('Grogol Grab', 0)).toEqual({ name: 'Grogol', sponsor: 'Grab' })
  })

  it('keeps short sponsors inline by default', () => {
    expect(splitSponsor('Pancoran bank bjb')).toEqual({ name: 'Pancoran bank bjb', sponsor: null })
    expect(splitSponsor('Kuningan Visa')).toEqual({ name: 'Kuningan Visa', sponsor: null })
    expect(splitSponsor('Bundaran HI Astra')).toEqual({ name: 'Bundaran HI Astra', sponsor: null })
  })

  it('matches regardless of the feed\'s casing, showing the listed sponsor', () => {
    expect(splitSponsor('Bundaran HI Astra', 0)).toEqual({ name: 'Bundaran HI', sponsor: 'ASTRA' })
    expect(splitSponsor('Senen TOYOTA Rangga')).toEqual({ name: 'Senen', sponsor: 'TOYOTA Rangga' })
  })

  it('leaves place names that only contain a sponsor word whole', () => {
    expect(splitSponsor('Menara Astra')).toEqual({ name: 'Menara Astra', sponsor: null })
    expect(splitSponsor('BNI City')).toEqual({ name: 'BNI City', sponsor: null })
  })

  it('has every sponsor at the end of its name', () => {
    for (const [full, sponsor] of Object.entries(STATION_SPONSORS)) {
      expect(full.endsWith(` ${sponsor}`), full).toBe(true)
    }
  })
})
