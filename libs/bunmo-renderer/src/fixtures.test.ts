import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { placeLabels } from './layout/place-labels'
import { parseMap } from './model/file'
import { buildScene } from './scene/build-scene'
import { findCrossings } from './scene/crossings'

describe.each(['taichung', 'taichung-raya', 'taichung-300', 'taiwan-boulevard', 'transjakarta-6', 'kaohsiung', 'taoyuan', 'taipei', 'new-york-ace', 'bart-locked-in', 'pyongyang', 'glasgow', 'peachfield', 'redwood', 'galactic-railroad'])('%s', (name) => {
  const raw: unknown = JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url), 'utf8'))
  const doc = parseMap(raw)

  it('opens without losing anything', () => {
    expect(doc).toEqual(raw)
  })

  it('draws every station', () => {
    const { spots, page } = buildScene(doc)
    expect(spots.size).toBe(Object.values(doc.nodes).filter(n => n.station).length)
    expect(page).not.toBeNull()
  })

  it('keeps lines off stations they pass', () => {
    expect(findCrossings(doc, buildScene(doc))).toEqual([])
  })

  it('has settled labels', () => {
    expect(placeLabels(doc)).toBe(doc)
  })
})
