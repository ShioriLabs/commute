import { expect, it } from 'vitest'
import { begin, commit, redo, undo } from './history'

it('undoes and redoes', () => {
  let h = commit(commit(begin(1), 2), 3)
  h = undo(undo(h))
  expect(h.present).toBe(1)
  expect(redo(h).present).toBe(2)
  expect(commit(redo(h), 9).future).toEqual([])
})
