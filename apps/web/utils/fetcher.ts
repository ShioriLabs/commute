export class FetchError extends Error {
  status: number
  /** When a closed route runs again, in ISO. Null for any other error. */
  nextServiceAt: string | null
  constructor(status: number, statusText: string, nextServiceAt: string | null = null) {
    super(`Request failed: ${status} ${statusText}`)
    this.name = 'FetchError'
    this.status = status
    this.nextServiceAt = nextServiceAt
  }
}

/**
 * How long each try may go without progress. The second is longer, or a connection that is only
 * slow never finishes.
 */
export const STALL_LIMITS_MS: [first: number, second: number] = [8_000, 20_000]

/** Nothing arrived in time. */
export class StalledError extends Error {
  constructor() {
    super('Request stalled')
    this.name = 'StalledError'
  }
}

/** Read the restart time from a CLOSED answer. Never throws. */
async function readNextServiceAt(res: Response): Promise<string | null> {
  try {
    const body = await res.json() as { error?: { code?: string, nextServiceAt?: string } }
    return body.error?.code === 'CLOSED' ? body.error.nextServiceAt ?? null : null
  } catch {
    return null
  }
}

/** One try. Never use AbortSignal.timeout; older phones lack it. */
async function attempt<T>(request: RequestInfo | URL, init: RequestInit | undefined, limit: number): Promise<T> {
  const controller = new AbortController()
  let stalled = false
  const stall = () => {
    stalled = true
    controller.abort()
  }
  let timer = setTimeout(stall, limit)
  try {
    const res = await fetch(request, { ...init, signal: controller.signal })
    if (!res.ok) {
      throw new FetchError(res.status, res.statusText, res.status === 404 ? await readNextServiceAt(res) : null)
    }
    // The headers are progress, so the body gets its own time.
    clearTimeout(timer)
    timer = setTimeout(stall, limit)
    return await res.json() as T
  } catch (err) {
    throw stalled && !(err instanceof FetchError) ? new StalledError() : err
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Throws on an error status, so SWR sees it. Retries a stalled request here, since trips turn off
 * SWR's own retry. Never retry anything else.
 */
export const fetcher = async <T = unknown>(request: RequestInfo | URL, init?: Omit<RequestInit, 'signal'>): Promise<T> => {
  const [first, second] = STALL_LIMITS_MS
  try {
    return await attempt<T>(request, init, first)
  } catch (err) {
    if (!(err instanceof StalledError)) throw err
  }
  // Keep `reload`. The service worker's first request stays open, and the browser makes a second one
  // for the same URL wait for it.
  return attempt<T>(request, { ...init, cache: 'reload' }, second)
}
