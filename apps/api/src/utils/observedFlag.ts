/**
 * Kill switch for observed headways. `wrangler kv key put --binding KV config:observed-headways off
 * --remote` turns it off; delete the key to turn it on. Held per isolate, refreshed per request by
 * middleware/observed-flag.ts.
 */
export const OBSERVED_HEADWAYS_FLAG_KEY = 'config:observed-headways'
export const OBSERVED_FLAG_CACHE_TTL = 60

let enabled = true

/**
 * The value each request started with. Without it, a flip mid-request caches one regime's answer
 * under the other's key.
 */
const perRequest = new WeakMap<Request, boolean>()

/** The isolate's last value. On a request path, use `observedHeadwaysEnabledFor`. */
export function observedHeadwaysEnabled(): boolean {
  return enabled
}

/** The value this request started with, else the isolate's. */
export function observedHeadwaysEnabledFor(request: Request): boolean {
  return perRequest.get(request) ?? enabled
}

export async function refreshObservedHeadwaysFlag(kv: KVNamespace | undefined, request?: Request): Promise<void> {
  // No binding in local dev and tests; keep the last value.
  if (kv) {
    try {
      enabled = (await kv.get(OBSERVED_HEADWAYS_FLAG_KEY, { cacheTtl: OBSERVED_FLAG_CACHE_TTL })) !== 'off'
    } catch {
      // Keep the last value when KV fails.
    }
  }
  // Pin after the read, so every later read agrees.
  if (request) perRequest.set(request, enabled)
}

/** For tests. */
export function setObservedHeadwaysEnabled(value: boolean): void {
  enabled = value
}

/**
 * Mode of the observed run times: `off`, `fields` (show estimates) or `sort` (also order by them,
 * the default). Set with `wrangler kv key put --binding KV config:observed-runtimes <mode>
 * --remote`. A flip needs no purge.
 */
export const OBSERVED_RUNTIMES_FLAG_KEY = 'config:observed-runtimes'

export type RuntimesMode = 'off' | 'fields' | 'sort'

const parseRuntimesMode = (value: string | null): RuntimesMode => (value === 'off' || value === 'fields' ? value : 'sort')

let runtimesMode: RuntimesMode = 'sort'
const runtimesPerRequest = new WeakMap<Request, RuntimesMode>()

/** The mode this request started with, else the isolate's. */
export function observedRuntimesModeFor(request: Request): RuntimesMode {
  return runtimesPerRequest.get(request) ?? runtimesMode
}

export async function refreshObservedRuntimesFlag(kv: KVNamespace | undefined, request?: Request): Promise<void> {
  if (kv) {
    try {
      runtimesMode = parseRuntimesMode(await kv.get(OBSERVED_RUNTIMES_FLAG_KEY, { cacheTtl: OBSERVED_FLAG_CACHE_TTL }))
    } catch {
      // Keep the last value when KV fails.
    }
  }
  if (request) runtimesPerRequest.set(request, runtimesMode)
}

/** For tests. */
export function setObservedRuntimesMode(mode: RuntimesMode): void {
  runtimesMode = mode
}
