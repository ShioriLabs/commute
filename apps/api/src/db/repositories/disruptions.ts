import { type CompiledQuery, sql } from 'kysely'

import { db } from 'db'
import type { Disruption, DisruptionScope } from 'db/schemas/disruptions'
import { Repository } from 'models/repository'

export type NoticeScope = Pick<DisruptionScope, 'operator' | 'lineCode' | 'stationId' | 'toStationId'>

export interface Notice extends Omit<Disruption, 'sourceRef' | 'createdAt'> {
  scopes: NoticeScope[]
}

export interface Draft {
  source: string
  note: string
  link: string | null
  minutes: number
  scope: NoticeScope
}

/** Every `now` is in Unix seconds. */
export class DisruptionRepository extends Repository {
  private d1: D1Database

  constructor(d1: D1Database) {
    super()
    this.d1 = d1
  }

  /** Write the notice and its scope together, unpublished. */
  async createDraft({ source, note, link, minutes, scope }: Draft, now: number): Promise<Notice> {
    const id = crypto.randomUUID()
    const row = { id, source, note, link, confirmedAt: now, expiresAt: now + minutes * 60 }
    const { operator, lineCode, stationId, toStationId } = scope

    const bind = ({ sql, parameters }: CompiledQuery) => this.d1.prepare(sql).bind(...parameters)
    await this.d1.batch([
      bind(db(this.d1).insertInto('disruptions').values(row).compile()),
      bind(db(this.d1).insertInto('disruptionScopes').values({ disruptionId: id, operator, lineCode, stationId, toStationId }).compile())
    ])

    return { ...row, type: null, publishedAt: null, endedAt: null, scopes: [scope] }
  }

  /** Publish a draft and start its time. Does nothing to one already published. */
  async publish(id: string, now: number) {
    await this.restart(id, now)
      .set({ publishedAt: now })
      .where('publishedAt', 'is', null)
      .execute()
  }

  /** Start the time again, expired or not. Does nothing to a draft or an ended notice. */
  async confirm(id: string, now: number) {
    await this.restart(id, now)
      .where('publishedAt', 'is not', null)
      .where('endedAt', 'is', null)
      .execute()
  }

  /** Count from `now`, for as long as was first chosen. */
  private restart(id: string, now: number) {
    return db(this.d1)
      .updateTable('disruptions')
      .set({ confirmedAt: now, expiresAt: sql<number>`${now} + expiresAt - confirmedAt` })
      .where('id', '=', id)
  }

  /** End a published notice. Keeps the first end time. */
  async end(id: string, now: number) {
    await db(this.d1)
      .updateTable('disruptions')
      .set({ endedAt: now })
      .where('id', '=', id)
      .where('publishedAt', 'is not', null)
      .where('endedAt', 'is', null)
      .execute()
  }

  /** Delete a draft. Published notices stay. */
  async discard(id: string) {
    await db(this.d1)
      .deleteFrom('disruptions')
      .where('id', '=', id)
      .where('publishedAt', 'is', null)
      .execute()
  }

  private noticesQuery() {
    return db(this.d1)
      .selectFrom('disruptions')
      .select(['id', 'source', 'type', 'note', 'link', 'publishedAt', 'confirmedAt', 'expiresAt', 'endedAt'])
  }

  async getById(id: string): Promise<Notice | null> {
    const row = await this.noticesQuery().where('id', '=', id).executeTakeFirst()
    if (!row) return null
    return (await this.withScopes([row]))[0] ?? null
  }

  /** Notices showing at `now`, latest confirmed first. */
  async getActive(now: number, limit: number): Promise<Notice[]> {
    const rows = await this.noticesQuery()
      .where('publishedAt', 'is not', null)
      .where('endedAt', 'is', null)
      .where('expiresAt', '>', now)
      .orderBy('confirmedAt', 'desc')
      .orderBy('id')
      .limit(limit)
      .execute()
    return this.withScopes(rows)
  }

  private async withScopes(rows: Omit<Notice, 'scopes'>[]): Promise<Notice[]> {
    if (rows.length === 0) return []
    const scopes = await db(this.d1)
      .selectFrom('disruptionScopes')
      .select(['disruptionId', 'operator', 'lineCode', 'stationId', 'toStationId'])
      .where('disruptionId', 'in', rows.map(row => row.id))
      .orderBy('id')
      .execute()
    return rows.map(row => ({
      ...row,
      scopes: scopes
        .filter(scope => scope.disruptionId === row.id)
        .map(({ operator, lineCode, stationId, toStationId }) => ({ operator, lineCode, stationId, toStationId }))
    }))
  }
}
