import { Operator, OPERATORS } from '@commute/constants'
import { TOPOLOGY } from 'db/data/topology'
import { LINES as KCI_LINES } from 'operators/kci/lines'
import { LINES as MRTJ_LINES } from 'operators/mrtj/lines'
import { LINES as LRTJ_LINES } from 'operators/lrtj/lines'
import { LINES as LRTJBDB_LINES } from 'operators/lrtjbdb/lines'
import { LINES as TJ_LINES } from 'operators/tj/lines'
import { LINES as APCGK_LINES } from 'operators/apcgk/lines'
import { Line } from 'models/line'
import { lineKey } from 'utils/ids'

/** Default each line's mode to its operator's. */
const withMode = (operator: Operator, lines: readonly Line[]): readonly Line[] =>
  lines.map(line => (line.mode ? line : { ...line, mode: OPERATORS[operator].mode }))

/** Lines with topology. Read the data directly; utils/topology would be a cycle. */
const LINES_WITH_TOPOLOGY = new Set(
  TOPOLOGY.map(topology => lineKey(topology.operator, topology.lineCode))
)

/** False means no page: /lines/:operator/:code needs topology. Stations still reference these lines. */
const withSearchable = (operator: Operator, lines: readonly Line[]): readonly Line[] =>
  lines.map(line => ({
    ...line,
    searchable: LINES_WITH_TOPOLOGY.has(lineKey(operator, line.lineCode))
  }))

const describe = (operator: Operator, lines: readonly Line[]): readonly Line[] =>
  withSearchable(operator, withMode(operator, lines))

export const ALL_LINES: Record<Operator, readonly Line[]> = {
  [OPERATORS.KCI.code]: describe('KCI', KCI_LINES),
  [OPERATORS.MRTJ.code]: describe('MRTJ', MRTJ_LINES),
  [OPERATORS.LRTJ.code]: describe('LRTJ', LRTJ_LINES),
  [OPERATORS.LRTJBDB.code]: describe('LRTJBDB', LRTJBDB_LINES),
  [OPERATORS.APCGK.code]: describe('APCGK', APCGK_LINES),
  [OPERATORS.TJ.code]: describe('TJ', TJ_LINES),
  [OPERATORS.NUL.code]: []
} as const

export const LINE_LOOKUP_TABLE: Map<string, Line> = new Map()

for (const [operator, lines] of Object.entries(ALL_LINES)) {
  for (const line of lines) {
    LINE_LOOKUP_TABLE.set(lineKey(operator, line.lineCode), line)
  }
}

export function getLineByOperator(operator: Operator, lineCode: string) {
  return LINE_LOOKUP_TABLE.get(lineKey(operator, lineCode)) ?? null
}
