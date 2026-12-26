/** Split a station number for its roundel: the prefix above, the position below. */

/** 'C13' to C and 13. TJ splits at the hyphen: '13-4' to 13 and 4. */
export function splitStationNumber(stationNumber: string): { prefix: string, num: string } {
  const brt = stationNumber.match(/^(\d+)-(.+)$/)
  if (brt) return { prefix: brt[1]!, num: brt[2]! }
  const match = stationNumber.match(/^([A-Za-z]+)(.*)$/)
  if (!match || !match[2]) return { prefix: '', num: stationNumber }
  return { prefix: match[1], num: match[2] }
}
