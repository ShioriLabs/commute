import { clampHeadway } from '../../../utils/headwayBounds'
import { type FoldInfo, fitFactorised, type ModelSpec, type Pool, type RateModel } from './fit'
import { columnsWithData, computeColumnScales } from './scale'

/**
 * What a rider sees without the model: the runtime's `scaledHeadway`, with scales fitted on the
 * fold's training days only.
 */
export interface FallbackLookups {
  /** Schedule value per stop or line, for a service day. */
  base: (day: 'WD' | 'SAT' | 'SUN', key: string) => number | undefined
  /** Directional schedule value for `line@stop@dir`, if any. */
  baseDir: (key: string) => number | undefined
  /** Service day of a WIB day (YYYYMMDD). */
  serviceDayOf: (day: string) => 'WD' | 'SAT' | 'SUN'
}

export function shippedFallbackSpec(lookups: FallbackLookups): ModelSpec {
  return {
    name: 'shipped fallback',
    fit(pool: Pool, fold?: FoldInfo): RateModel {
      const model = fitFactorised(pool)
      const scales = computeColumnScales(
        model,
        lookups.base,
        lookups.baseDir,
        new Set(columnsWithData(model))
      )
      const byId = new Map(scales.map(s => [s.id, s]))
      const serviceDay = fold ? lookups.serviceDayOf(fold.day) : 'WD'

      return {
        headway(key, dayType, hour) {
          const scale = byId.get(`${dayType}:${hour}`)
          if (!scale) return undefined
          const lineStop = key.slice(0, key.lastIndexOf('@'))
          const line = key.slice(0, key.indexOf('@'))
          const directional = lookups.baseDir(key)
          const schedule = directional ?? lookups.base(serviceDay, lineStop) ?? lookups.base(serviceDay, line)
          if (schedule === undefined || schedule <= 0) return undefined
          const multiplier = directional === undefined ? scale.scale : (scale.scaleDir ?? scale.scale)
          const scaled = scale.cap === undefined ? schedule * multiplier : Math.min(schedule * multiplier, scale.cap)
          // Only lengthen a wait, as the runtime does.
          return clampHeadway(Math.max(schedule, scaled))
        }
      }
    }
  }
}
