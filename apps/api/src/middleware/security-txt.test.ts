import { describe, expect, it } from 'vitest'
import { securityTxt, securityTxtResponse } from '@commute/constants'

describe('security.txt', () => {
  it('always expires in the future, within the year RFC 9116 recommends', () => {
    const now = new Date('2026-12-26T11:20:30.456Z')
    const expires = /^Expires: (.+)$/m.exec(securityTxt(now))![1]!
    expect(expires).toBe('2027-06-24T11:20:30Z')
    expect(securityTxt(now)).toMatch(/^Contact: mailto:/m)
  })

  it('answers both paths as plain text, and nothing else', () => {
    for (const path of ['/.well-known/security.txt', '/security.txt']) {
      expect(securityTxtResponse(path)?.headers.get('content-type')).toBe('text/plain; charset=utf-8')
    }
    expect(securityTxtResponse('/.well-known/assetlinks.json')).toBeNull()
  })
})
