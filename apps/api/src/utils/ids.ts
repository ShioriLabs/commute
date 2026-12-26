/** Key for a line. Codes are only unique per operator. */
export function lineKey(operator: string, lineCode: string): string {
  return `${operator}:${lineCode}`
}

/** The line code of an `operator:lineCode` key. */
export function lineCodeOf(key: string): string {
  return key.slice(key.indexOf(':') + 1)
}

/** The station code of an `OPERATOR-CODE` id. */
export function stationCodeOf(operator: string, stationId: string): string {
  return stationId.slice(operator.length + 1)
}
