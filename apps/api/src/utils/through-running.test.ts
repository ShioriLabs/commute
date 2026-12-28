import { describe, expect, it } from 'vitest'
import { GroupingSchedule } from 'db/schemas/schedules'
import { buildStationNameIndex } from 'utils/directions'
import { applyThroughRunning } from 'utils/through-running'

const nameIndex = buildStationNameIndex([
  { code: 'KPB', name: 'KAMPUNG BANDAN', formattedName: 'Kampung Bandan' },
  { code: 'CKR', name: 'CIKARANG', formattedName: 'Cikarang' }
])

const row = (tripNumber: string, boundFor = 'Kampung Bandan'): GroupingSchedule =>
  ({ id: tripNumber, lineCode: 'C', boundFor, tripNumber, estimatedDeparture: new Date() })

describe('applyThroughRunning', () => {
  const onward = async (_: string, __: string, trips: string[]) =>
    trips.flatMap(trip => (trip === '5506' ? [{ tripNumber: trip, boundFor: 'Cikarang' }] : []))

  it('shows the N+1 terminus for Full Racket trains at showAt stations', async () => {
    const result = await applyThroughRunning([row('5505'), row('5037'), row('5507')], { operator: 'KCI', stationCode: 'AK', nameIndex, onward })
    // 5505 continues as 5506; 5037 is Half Racket; 5507 has no continuation.
    expect(result.map(r => r.boundFor)).toEqual(['Cikarang', 'Kampung Bandan', 'Kampung Bandan'])
  })

  it('follows altered trains, whose numbers end in A', async () => {
    const altered = async (_: string, __: string, trips: string[]) =>
      trips.includes('5572A') ? [{ tripNumber: '5572A', boundFor: 'Bekasi' }] : []
    const result = await applyThroughRunning([row('5571A')], { operator: 'KCI', stationCode: 'AK', nameIndex, onward: altered })
    expect(result[0]!.boundFor).toBe('Bekasi')
  })

  it('leaves other stations alone', async () => {
    const result = await applyThroughRunning([row('5505')], { operator: 'KCI', stationCode: 'DU', nameIndex, onward })
    expect(result[0]!.boundFor).toBe('Kampung Bandan')
  })
})
