/** Fetch fares, stations and operators, with a long in-memory cache. */
import { API_BASE_URL } from '../env'
import type { APIEnvelope } from './schedules-types'
import type { FareResult, OperatorSummary, StationDetail, StationTransfer } from './network-types'

const TTL_MS = 5 * 60_000

const cache = new Map<string, { at: number, data: unknown }>()
const inflight = new Map<string, Promise<unknown>>()

function getJSON<T>(path: string): Promise<T> {
  const hit = cache.get(path)
  if (hit && Date.now() - hit.at < TTL_MS) return Promise.resolve(hit.data as T)

  const pending = inflight.get(path)
  if (pending) return pending as Promise<T>

  const url = new URL(path, API_BASE_URL).href
  const req = fetch(url, { headers: { accept: 'application/json' } })
    .then(async (res) => {
      if (!res.ok) throw new Error(`${path} HTTP ${res.status}`)
      const body = (await res.json()) as APIEnvelope<T>
      if (body.status !== 200 || body.data === undefined) {
        throw new Error(body.error?.message ?? `${path} unavailable`)
      }
      cache.set(path, { at: Date.now(), data: body.data })
      return body.data
    })
    .finally(() => {
      inflight.delete(path)
    })

  inflight.set(path, req)
  return req
}

/** The tarif beat. Keep in step with the map's highlight. A short run stays readable on phones. */
export const FARE_FROM = 'MRTJ-BLM'
export const FARE_TO = 'MRTJ-DKA'

export function fetchCorridorFare(): Promise<FareResult> {
  return getJSON<FareResult>(`/fares/${FARE_FROM}/${FARE_TO}`)
}

/** The station and API beats: Rasuna Said. Lowercase codes 404. */
export const STATION_OPERATOR = 'LRTJBDB'
export const STATION_CODE = 'RAS'

export function fetchStationDetail(): Promise<StationDetail> {
  return getJSON<StationDetail>(`/stations/${STATION_OPERATOR}/${STATION_CODE}`)
}

export function fetchStationTransfers(): Promise<StationTransfer[]> {
  return getJSON<StationTransfer[]>(
    `/stations/${STATION_OPERATOR}/${STATION_CODE}/transfers`
  )
}

/**
 * The rute beat: LRT, a walk at Cikoko, then KRL. Keep in step with the highlight set in
 * network-scene.ts.
 */
export const ROUTE_FROM = 'LRTJBDB-PAN'
export const ROUTE_TO = 'KCI-PSM'

export function fetchJourney(): Promise<FareResult> {
  return getJSON<FareResult>(`/fares/${ROUTE_FROM}/${ROUTE_TO}`)
}

/** The cakupan beat. Includes TransJakarta; the panel filters it out. */
export function fetchOperators(): Promise<OperatorSummary[]> {
  return getJSON<OperatorSummary[]>('/operators')
}
