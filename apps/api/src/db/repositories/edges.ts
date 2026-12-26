import { db } from 'db'
import { TOPOLOGY } from 'db/data/topology'
import { Repository } from 'models/repository'

/** Lines the router may use. Edges for lines outside TOPOLOGY would split BRT rides across feeders. */
const ROUTABLE_LINE_CODES = [...new Set(TOPOLOGY.map(t => t.lineCode))]

export class EdgeRepository extends Repository {
  private d1: D1Database

  constructor(d1: D1Database) {
    super()
    this.d1 = d1
  }

  /** Load ride edges and INTERNAL transfers for the router. */
  async getGraphInputs() {
    const [edges, transfers] = await Promise.all([
      db(this.d1).selectFrom('edges').selectAll().where('lineCode', 'in', ROUTABLE_LINE_CODES).execute(),
      db(this.d1).selectFrom('transfers').selectAll().where('dataType', '=', 'INTERNAL').execute()
    ])
    return { edges, transfers }
  }
}
