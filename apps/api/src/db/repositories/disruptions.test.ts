import { beforeEach, describe, expect, it } from 'vitest'

import { createTestD1, type TestD1 } from 'db/testing/sqlite-d1'
import { DisruptionRepository, type Draft } from './disruptions'

const NOW = 1_800_000_000
const HOUR = 3600

const DRAFT: Draft = {
  source: 'MAINTAINER',
  note: 'Pintu rungkad',
  link: null,
  minutes: 60,
  scope: { operator: 'LRTJBDB', lineCode: 'BK', stationId: null, toStationId: null }
}

let db: TestD1
let repo: DisruptionRepository

beforeEach(() => {
  db = createTestD1()
  repo = new DisruptionRepository(db.d1)
})

const activeIds = async (now: number, limit = 10) => (await repo.getActive(now, limit)).map(({ id }) => id)

describe('DisruptionRepository', () => {
  it('writes a draft with its scope, and does not show it', async () => {
    const draft = await repo.createDraft(DRAFT, NOW)
    expect(await repo.getById(draft.id)).toEqual(draft)
    expect(draft).toMatchObject({ publishedAt: null, expiresAt: NOW + HOUR, scopes: [DRAFT.scope] })
    expect(await activeIds(NOW)).toEqual([])
  })

  it('writes nothing when the scope fails', async () => {
    const scope = { ...DRAFT.scope, stationId: 'LRTJBDB-NOPE' }
    await expect(repo.createDraft({ ...DRAFT, scope }, NOW)).rejects.toThrow()
    expect(db.query('SELECT * FROM disruptions')).toEqual([])
  })

  it('starts the time at publishing, once', async () => {
    const { id } = await repo.createDraft({ ...DRAFT, minutes: 30 }, NOW)
    await repo.publish(id, NOW + 100)
    await repo.publish(id, NOW + 200)
    expect(await repo.getById(id)).toMatchObject({
      publishedAt: NOW + 100, confirmedAt: NOW + 100, expiresAt: NOW + 100 + 1800
    })
  })

  it('stops showing at the expiry, and shows again when confirmed', async () => {
    const { id } = await repo.createDraft(DRAFT, NOW)
    await repo.publish(id, NOW)
    expect(await activeIds(NOW + HOUR - 1)).toEqual([id])
    expect(await activeIds(NOW + HOUR)).toEqual([])

    await repo.confirm(id, NOW + 2 * HOUR)
    expect(await activeIds(NOW + 3 * HOUR - 1)).toEqual([id])
    expect(await repo.getById(id)).toMatchObject({ publishedAt: NOW, confirmedAt: NOW + 2 * HOUR })
  })

  it('stays ended', async () => {
    const { id } = await repo.createDraft(DRAFT, NOW)
    await repo.publish(id, NOW)
    await repo.end(id, NOW + 10)
    const ended = await repo.getById(id)
    expect(ended).toMatchObject({ endedAt: NOW + 10 })

    await repo.end(id, NOW + 20)
    await repo.confirm(id, NOW + 20)
    await repo.publish(id, NOW + 20)
    expect(await repo.getById(id)).toEqual(ended)
    expect(await activeIds(NOW + 20)).toEqual([])
  })

  it('does not confirm or end a draft', async () => {
    const draft = await repo.createDraft(DRAFT, NOW)
    await repo.confirm(draft.id, NOW + 10)
    await repo.end(draft.id, NOW + 10)
    expect(await repo.getById(draft.id)).toEqual(draft)
  })

  it('discards drafts only', async () => {
    const draft = await repo.createDraft(DRAFT, NOW)
    const sent = await repo.createDraft(DRAFT, NOW)
    await repo.publish(sent.id, NOW)
    await repo.discard(draft.id)
    await repo.discard(sent.id)
    expect(await repo.getById(draft.id)).toBeNull()
    expect(await repo.getById(sent.id)).not.toBeNull()
    expect(db.query('SELECT disruptionId FROM disruptionScopes')).toEqual([{ disruptionId: sent.id }])
  })

  it('lists the latest confirmed first, up to the limit', async () => {
    const ids: string[] = []
    for (let i = 0; i < 3; i++) {
      const { id } = await repo.createDraft(DRAFT, NOW)
      await repo.publish(id, NOW + i)
      ids.push(id)
    }
    await repo.confirm(ids[0]!, NOW + 10)
    expect(await activeIds(NOW + 10, 2)).toEqual([ids[0], ids[2]])
  })
})
