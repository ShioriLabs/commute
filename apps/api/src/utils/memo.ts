/** Get or compute, per isolate. Synchronous only: cache an async loader's value, never its promise. */
export function memoize<K, V>(cache: Map<K, V>, key: K, compute: () => V): V {
  if (cache.has(key)) return cache.get(key) as V

  const value = compute()
  cache.set(key, value)
  return value
}
