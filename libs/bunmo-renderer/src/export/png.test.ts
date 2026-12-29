import { describe, expect, it } from 'vitest'
import type { Scene } from '../scene/build-scene'
import { exportScales, exportSize, MAX_SIDE } from './png'

const page = (width: number, height: number) => ({ page: { minX: -10.3, minY: 0, maxX: width - 10.3, maxY: height } }) as Scene

describe('PNG sizes', () => {
  it('offers every scale that fits, then the largest possible', () => {
    expect(exportScales(page(4000, 3000))).toEqual([1, 2, 4])
    expect(exportScales(page(MAX_SIDE / 4, 3000))).toEqual([1, 2, 4])
    expect(exportScales(page(MAX_SIDE / 2, 3000))).toEqual([1, 2])
    expect(exportScales(page(5000, 6000))).toEqual([1, 2, MAX_SIDE / 6000])
    expect(exportScales({ page: null } as unknown as Scene)).toEqual([])
  })

  it('never goes over the limit', () => {
    for (let side = 16385; side < 40000; side += 37.3) {
      const scene = page(side, side / 2)
      expect(exportSize(scene, exportScales(scene)[0])!.width).toBe(MAX_SIDE)
    }
  })
})
