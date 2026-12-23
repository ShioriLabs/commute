import { expect, it } from 'vitest'
import { addText } from '../model/decor'
import { addStation, updateStation } from '../model/edit'
import { buildScene } from '../scene/build-scene'
import { at, mapOf } from '../test-map'
import { tapAt } from './tap'

const base = mapOf(['a', 'rail', [[0, 0], [10, 0], [10, 10]]])
const added = addStation(base, { x: 200, y: 0 })
const doc = updateStation(added.doc, added.id, { name: 'Swan', ref: 'GR-SWAN' })
const tap = (x: number, y: number, slack = 2, d = doc) => tapAt(d, buildScene(d), { x, y }, slack)

it('names the station and its ID in the app', () => {
  expect(tap(200, 0)).toEqual({ kind: 'station', id: added.id, name: 'Swan', ref: 'GR-SWAN' })
})

it('finds lines, on their bends too', () => {
  expect(tap(350, 0)).toEqual({ kind: 'line', id: 'a' })
  const bend = buildScene(doc).lines[0].stops.find(s => s.node === at(doc, 10, 0))!.at
  expect(tap(bend.x, bend.y)).toEqual({ kind: 'line', id: 'a' })
})

it('finds nothing on empty ground', () => {
  expect(tap(200, 400)).toBeNull()
})

it('reaches a line through text on top of it', () => {
  expect(tap(350, 0, 2, addText(doc, { x: 350, y: 0 }, 'place', 'Milky Way').doc)).toEqual({ kind: 'line', id: 'a' })
})

it('picks the nearest of two stations within reach', () => {
  const near = addStation(doc, { x: 250, y: 0 })
  expect(tap(222, 0, 60, near.doc)).toMatchObject({ id: added.id })
  expect(tap(228, 0, 60, near.doc)).toMatchObject({ id: near.id })
})
