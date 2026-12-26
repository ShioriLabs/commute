export class FetchError extends Error {
  status: number
  constructor(status: number, statusText: string) {
    super(`Request failed: ${status} ${statusText}`)
    this.name = 'FetchError'
    this.status = status
  }
}

/** Throws on an error status, so SWR sees it. */
export const fetcher = async <T = unknown>(request: RequestInfo | URL, init?: RequestInit): Promise<T> => {
  const res = await fetch(request, init)
  if (!res.ok) throw new FetchError(res.status, res.statusText)
  return res.json() as Promise<T>
}
