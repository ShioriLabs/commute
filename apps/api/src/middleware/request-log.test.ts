import { describe, expect, it, vi } from 'vitest'
import app from 'app'

const env = {
  API_VERSION: 'v1',
  KV: { get: async (key: string) => key.startsWith('config:') ? null : { stations: [] }, put: async () => undefined },
  RATE_LIMIT_DEFAULT: { limit: async () => ({ success: true }) }
}
const ctx = { waitUntil: () => {}, passThroughException: () => {} }

async function logged(path: string, bindings: object = env): Promise<Record<string, unknown>> {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  await app.request(path, { headers: { 'CF-Connecting-IP': '203.0.113.7' } }, bindings, ctx as never)
  const lines = log.mock.calls.map(call => String(call[0])).filter(line => line.startsWith('{"path"'))
  log.mockRestore()
  expect(lines).toHaveLength(1)
  return JSON.parse(lines[0]!) as Record<string, unknown>
}

describe('requestLog pathClass', () => {
  it.each([
    ['/stations', '/stations'],
    ['/stations/KCI/MRI', '/stations/:operator/:stationCode'],
    ['/stations/MRTJ/BLM', '/stations/:operator/:stationCode'],
    ['/stations/KCI/MRI/timetable', '/stations/:operator/:stationCode/timetable'],
    // Also matches /timetable/:line, which comes later.
    ['/stations/KCI/MRI/timetable/grouped', '/stations/:operator/:stationCode/timetable/grouped'],
    ['/stations/KCI/MRI/timetable/C', '/stations/:operator/:stationCode/timetable/:line'],
    ['/hubs/dukuh-atas', '/hubs/:slug'],
    ['/lines/KCI/C', '/lines/:operator/:lineCode'],
    ['/fares/KCI-MRI/MRTJ-DKA', '/fares/:from/:to'],
    ['/_internal/otw/KCI-MRI/MRTJ-DKA?inside=1', '/_internal/otw/:from/:to']
  ])('groups %s', async (path, pathClass) => {
    expect((await logged(path)).pathClass).toBe(pathClass)
  })

  it('falls back to the section when nothing matches or the limiter answers', async () => {
    expect((await logged('/stations/KCI/MRI/nope/nope')).pathClass).toBe('/stations/*')
    expect((await logged('/nope')).pathClass).toBe('/*')
    const limited = await logged('/stations/KCI/MRI', { ...env, RATE_LIMIT_DEFAULT: { limit: async () => ({ success: false }) } })
    expect(limited).toMatchObject({ status: 429, pathClass: '/stations/*' })
  })

  it('never logs the IP', async () => {
    expect(JSON.stringify(await logged('/stations/KCI/MRI'))).not.toContain('203.0.113.7')
  })
})
