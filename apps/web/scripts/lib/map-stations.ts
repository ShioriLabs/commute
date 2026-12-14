export const PROD_API = 'https://api.commute.shiorilabs.id'

const HEADERS = { 'User-Agent': 'commute-build' }

async function get<T>(base: string, route: string): Promise<T> {
  const res = await fetch(`${base}${route}`, { headers: HEADERS, signal: AbortSignal.timeout(60_000) })
  if (!res.ok) throw new Error(`${route}: HTTP ${res.status}`)
  return ((await res.json()) as { data: T }).data
}

export interface StationInfo { name: string }

export async function fetchStations(base = PROD_API): Promise<Map<string, StationInfo>> {
  const data = await get<{ id: string, name: string }[]>(base, '/stations')
  return new Map(data.map(s => [s.id, { name: s.name }]))
}

interface LineDetail { segments: { stations: { id: string, stationNumber: string | null }[] }[] }
interface Operator { code: string, mode: string, lines: { lineCode: string }[] }

/** Station id -> the numbers printed in its rail roundels ("B20", "AB01"). TJ haltes print none. */
export async function fetchStationNumbers(base = PROD_API): Promise<Map<string, string[]>> {
  const operators = await get<Operator[]>(base, '/operators')
  const out = new Map<string, Set<string>>()
  for (const op of operators) {
    if (op.code === 'TJ') continue
    for (const line of op.lines) {
      const detail = await get<LineDetail>(base, `/lines/${op.code}/${encodeURIComponent(line.lineCode)}`)
      for (const seg of detail.segments) {
        for (const st of seg.stations) {
          if (!st.stationNumber) continue
          if (!out.has(st.id)) out.set(st.id, new Set())
          out.get(st.id)!.add(st.stationNumber)
        }
      }
    }
  }
  return new Map([...out].map(([id, set]) => [id, [...set]]))
}
