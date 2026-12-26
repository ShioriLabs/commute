import { DAY_HEADWAYS_S, HEADWAYS_S, STOP_HEADWAYS_S } from '../db/data/headways'
import type { ServiceDay } from '../db/data/service-hours'
import { memoize } from './memo'

/**
 * Headways for a day: per line, then per stop, then the day's changes. Keyed `lineCode@stationId`,
 * else `lineCode`.
 */
const cache = new Map<ServiceDay, Map<string, number>>()
export function baseHeadways(day: ServiceDay): Map<string, number> {
  return memoize(cache, day, () => {
    const base = new Map([...Object.entries(HEADWAYS_S), ...Object.entries(STOP_HEADWAYS_S)])
    if (day !== 'ALL') {
      const prefix = `${day}:`
      for (const [key, seconds] of Object.entries(DAY_HEADWAYS_S)) {
        if (key.startsWith(prefix)) base.set(key.slice(prefix.length), seconds)
      }
    }
    return base
  })
}
